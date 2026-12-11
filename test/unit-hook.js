/*
 * Unit test for page-hook.js: sandboxes the MAIN-world script with a fake
 * WebSocket and checks that outgoing chat payloads are translated, ordered and
 * passed through correctly.
 *
 *   node test/unit-hook.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SOURCE = fs.readFileSync(path.resolve(__dirname, '..', 'extension', 'src', 'page-hook.js'), 'utf8');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, timeout = 3000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = predicate();
    if (value) return value;
    await sleep(5);
  }
  return null;
}

class FakeSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    this.sent = [];
  }
  send(data) {
    this.sent.push(data);
  }
}

function createHook() {
  const listeners = [];
  const posted = [];

  const windowObject = {
    postMessage(payload) {
      posted.push(payload);
    },
    addEventListener(type, handler) {
      if (type === 'message') listeners.push(handler);
    },
  };

  const context = vm.createContext({
    window: windowObject,
    WebSocket: FakeSocket,
    setTimeout,
    clearTimeout,
    console,
  });

  vm.runInContext(SOURCE, context, { filename: 'page-hook.js' });

  const dispatch = (payload) => {
    for (const listener of listeners) {
      listener({ data: { __tsx: 1, dir: 'to-page', ...payload } });
    }
  };

  return { posted, dispatch, FakeSocket, windowObject };
}

function findRequest(posted, id) {
  return posted.find((p) => p.type === 'outgoing-request' && (id === undefined || p.id === id));
}

async function main() {
  const hook = createHook();

  check('hook announces itself to the content script', hook.posted.some((p) => p.type === 'hello'));

  hook.dispatch({
    type: 'config',
    config: { enabled: true, translateOutgoing: true, peerLang: 'en' },
  });

  // --- single message ------------------------------------------------------
  const socket = new hook.FakeSocket('wss://api.twostrangers.dev/ws');
  socket.send(JSON.stringify({ t: 'msg', m: 'hola, ¿cómo estás?' }));

  const first = await waitFor(() => findRequest(hook.posted));
  check('chat message triggers a translation request', !!first, first ? first.text : 'none');

  hook.dispatch({ type: 'outgoing-result', id: first.id, text: 'hi, how are you?' });
  await waitFor(() => socket.sent.length === 1);
  check(
    'socket receives the translated payload',
    socket.sent[0] === JSON.stringify({ t: 'msg', m: 'hi, how are you?' }),
    socket.sent[0]
  );

  // --- ordering: requests are serialised per socket -----------------------
  const ordered = new hook.FakeSocket('wss://api.twostrangers.dev/ws');
  const before = hook.posted.filter((p) => p.type === 'outgoing-request').length;

  ordered.send(JSON.stringify({ t: 'msg', m: 'primer mensaje' }));
  ordered.send(JSON.stringify({ t: 'msg', m: 'segundo mensaje' }));

  const firstOfBatch = await waitFor(() => hook.posted.filter((p) => p.type === 'outgoing-request')[before]);
  check('first message requests translation', !!firstOfBatch, firstOfBatch ? firstOfBatch.text : 'none');
  await sleep(50);
  const inFlight = hook.posted.filter((p) => p.type === 'outgoing-request').length - before;
  check('second message waits for the first translation', inFlight === 1, `${inFlight} in flight`);

  hook.dispatch({ type: 'outgoing-result', id: firstOfBatch.id, text: 'first message' });
  const secondOfBatch = await waitFor(
    () => hook.posted.filter((p) => p.type === 'outgoing-request')[before + 1]
  );
  check('second message requests translation after the first resolves', !!secondOfBatch);

  if (secondOfBatch) {
    hook.dispatch({ type: 'outgoing-result', id: secondOfBatch.id, text: 'second message' });
  }
  await waitFor(() => ordered.sent.length === 2);
  check(
    'send order matches typing order',
    ordered.sent[0] === JSON.stringify({ t: 'msg', m: 'first message' }) &&
      ordered.sent[1] === JSON.stringify({ t: 'msg', m: 'second message' }),
    JSON.stringify(ordered.sent)
  );

  // --- non-chat payloads ---------------------------------------------------
  const meta = new hook.FakeSocket('wss://api.twostrangers.dev/ws');
  meta.send(JSON.stringify({ t: 'typing', on: true }));
  await sleep(20);
  check('typing events pass through untouched', meta.sent[0] === JSON.stringify({ t: 'typing', on: true }), meta.sent[0]);

  // --- other sockets ------------------------------------------------------
  const foreign = new hook.FakeSocket('wss://example.com/ws');
  foreign.send(JSON.stringify({ t: 'msg', m: 'hola' }));
  await sleep(20);
  check('non-TwoStrangers sockets are not intercepted', foreign.sent[0] === JSON.stringify({ t: 'msg', m: 'hola' }));

  // --- disabled -----------------------------------------------------------
  hook.dispatch({ type: 'config', config: { translateOutgoing: false } });
  const off = new hook.FakeSocket('wss://api.twostrangers.dev/ws');
  off.send(JSON.stringify({ t: 'msg', m: 'hola' }));
  await sleep(30);
  check('disabled switch bypasses translation', off.sent[0] === JSON.stringify({ t: 'msg', m: 'hola' }));
  hook.dispatch({ type: 'config', config: { translateOutgoing: true } });

  // --- timeout fallback ---------------------------------------------------
  const stalled = new hook.FakeSocket('wss://api.twostrangers.dev/ws');
  stalled.send(JSON.stringify({ t: 'msg', m: 'mensaje sin traducir' }));
  const stalledDone = await waitFor(() => stalled.sent.length === 1, 9000);
  check('unanswered translation falls back to the original text', !!stalledDone && stalled.sent[0] === JSON.stringify({ t: 'msg', m: 'mensaje sin traducir' }), stalled.sent[0]);

  // --- on-device engine: language-pack progress and error codes -------------
  const monitorListeners = [];
  hook.windowObject.Translator = {
    availability: async () => 'downloadable',
    create: async (options) => {
      if (options.monitor) {
        options.monitor({
          addEventListener(type, handler) {
            if (type === 'downloadprogress') monitorListeners.push(handler);
          },
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
      return { translate: async (text) => `[es] ${text}` };
    },
  };

  hook.dispatch({ type: 'prepare-builtin', id: 7001, source: 'de', target: 'es' });
  await sleep(20);
  if (monitorListeners.length) monitorListeners[0]({ loaded: 0.42 });
  const prepared = await waitFor(() => hook.posted.find((p) => p.type === 'prepare-result' && p.id === 7001));
  check('language pack preparation resolves', !!(prepared && prepared.ok), JSON.stringify(prepared));
  check(
    'language pack download progress is forwarded',
    hook.posted.some((p) => p.type === 'builtin-progress' && p.loaded === 0.42),
    JSON.stringify(hook.posted.filter((p) => p.type === 'builtin-progress'))
  );

  delete hook.windowObject.Translator;
  hook.dispatch({ type: 'builtin-translate', id: 7002, text: 'hola', target: 'es', source: 'auto' });
  const unavailable = await waitFor(() =>
    hook.posted.find((p) => p.type === 'builtin-result' && p.id === 7002)
  );
  check(
    'missing Translator API reports a code, not a Spanish string',
    !!unavailable && unavailable.ok === false && unavailable.code === 'builtin_unavailable',
    JSON.stringify(unavailable)
  );

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error('Unit test crashed:', error);
  process.exit(2);
});
