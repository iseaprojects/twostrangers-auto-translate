/*
 * TwoStrangers Auto-Translate — MAIN-world hook.
 *
 * Runs in the page's own JavaScript context, which gives it two things the
 * isolated content script cannot have:
 *   1. Chrome's built-in Translator / LanguageDetector APIs (on-device engine).
 *   2. The ability to wrap WebSocket.prototype.send, so outgoing chat messages
 *      can be translated before they leave the browser.
 */
(() => {
  'use strict';
  if (window.__tsxHookInstalled) return;
  window.__tsxHookInstalled = true;

  const OUTGOING_TIMEOUT = 6000;
  const config = { translateOutgoing: false, peerLang: 'en', enabled: true };

  const outgoingPending = new Map();
  let requestId = 0;

  const post = (payload) => {
    try {
      window.postMessage({ __tsx: 1, dir: 'to-content', ...payload }, '*');
    } catch {
      /* structured clone failure — ignore */
    }
  };

  // The MAIN world has no chrome.i18n, so failures travel as codes and the
  // content script turns them into localized text.
  const hookError = (code, params = []) => {
    const error = new Error(code);
    error.code = code;
    error.params = params;
    return error;
  };

  /* ------------------------------------------------------------ on-device -- */

  const detectors = new Map();
  const translators = new Map();

  const hasTranslator = () => typeof window.Translator !== 'undefined';
  const hasDetector = () => typeof window.LanguageDetector !== 'undefined';

  function pairKey(source, target) {
    return `${source}>${target}`;
  }

  // Chrome 138+ reports language-pack downloads through a `monitor` callback:
  // the content script turns that into a percentage in the panel.
  const monitorProgress = (pair) => (monitor) => {
    try {
      monitor.addEventListener('downloadprogress', (event) => {
        const loaded = Number(event && event.loaded);
        if (!Number.isFinite(loaded)) return;
        post({ type: 'builtin-progress', pair, loaded: Math.min(1, Math.max(0, loaded)) });
      });
    } catch {
      /* older builds: no download events */
    }
  };

  async function detectLanguage(text) {
    if (!hasDetector()) return null;
    let detector = detectors.get('default');
    if (!detector) {
      detector = await window.LanguageDetector.create({
        monitor: monitorProgress('detector'),
      });
      detectors.set('default', detector);
    }
    const results = await detector.detect(text);
    for (const item of results || []) {
      if (!item || typeof item.detectedLanguage !== 'string') continue;
      const tag = item.detectedLanguage.split('-')[0].toLowerCase();
      if (tag && tag !== 'und') return tag;
    }
    return null;
  }

  async function getTranslator(source, target) {
    const key = pairKey(source, target);
    let translator = translators.get(key);
    if (translator) return translator;
    translator = await window.Translator.create({
      sourceLanguage: source,
      targetLanguage: target,
      monitor: monitorProgress(key),
    });
    translators.set(key, translator);
    post({ type: 'builtin-progress', pair: key, loaded: 1 });
    return translator;
  }

  async function builtinTranslate({ text, target, source = 'auto' }) {
    if (!hasTranslator()) throw hookError('builtin_unavailable');
    const detected = source && source !== 'auto' ? source : await detectLanguage(text);
    const from = detected || 'en';
    if (from === target) return { text, source: from, same: true, provider: 'chrome-local' };

    const availability = await window.Translator.availability({
      sourceLanguage: from,
      targetLanguage: target,
    });
    if (availability === 'unavailable') {
      throw hookError('builtin_no_pack', [from, target]);
    }
    const translator = await getTranslator(from, target);
    const output = await translator.translate(text);
    return { text: output, source: from, same: false, provider: 'chrome-local' };
  }

  /* -------------------------------------------------------- outgoing chat -- */

  // One promise chain per socket keeps messages in the order the user typed them.
  const sendChains = new WeakMap();
  const nativeSend = WebSocket.prototype.send;

  function translateForPeer(text) {
    return new Promise((resolve) => {
      const id = ++requestId;
      const timer = setTimeout(() => {
        outgoingPending.delete(id);
        resolve(text);
      }, OUTGOING_TIMEOUT);
      outgoingPending.set(id, { resolve, timer });
      post({ type: 'outgoing-request', id, text });
    });
  }

  function isChatSocket(socket) {
    try {
      return typeof socket.url === 'string' && socket.url.includes('twostrangers');
    } catch {
      return false;
    }
  }

  WebSocket.prototype.send = function send(data) {
    if (!config.translateOutgoing || !config.enabled || typeof data !== 'string') {
      return nativeSend.call(this, data);
    }
    if (!isChatSocket(this)) return nativeSend.call(this, data);

    let envelope;
    try {
      envelope = JSON.parse(data);
    } catch {
      return nativeSend.call(this, data);
    }
    if (!envelope || envelope.t !== 'msg' || typeof envelope.m !== 'string' || !envelope.m.trim()) {
      return nativeSend.call(this, data);
    }

    const socket = this;
    const previous = sendChains.get(socket) || Promise.resolve();
    const next = previous
      .then(() => translateForPeer(envelope.m))
      .then((translated) => {
        const payload = translated && translated.trim() && translated !== envelope.m
          ? JSON.stringify({ ...envelope, m: translated })
          : data;
        nativeSend.call(socket, payload);
      })
      .catch(() => {
        try {
          nativeSend.call(socket, data);
        } catch {
          /* socket already closed */
        }
      });
    sendChains.set(socket, next.catch(() => {}));
  };

  /* ------------------------------------------------------------ messaging -- */

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.__tsx !== 1 || data.dir !== 'to-page') return;

    switch (data.type) {
      case 'config':
        Object.assign(config, data.config || {});
        break;

      case 'outgoing-result': {
        const pending = outgoingPending.get(data.id);
        if (!pending) break;
        outgoingPending.delete(data.id);
        clearTimeout(pending.timer);
        pending.resolve(typeof data.text === 'string' ? data.text : '');
        break;
      }

      case 'builtin-translate': {
        const { id } = data;
        builtinTranslate(data)
          .then((result) => post({ type: 'builtin-result', id, ok: true, ...result }))
          .catch((error) =>
            post({
              type: 'builtin-result',
              id,
              ok: false,
              code: error && error.code,
              params: (error && error.params) || [],
              error: (error && error.message) || String(error),
            })
          );
        break;
      }

      case 'prepare-builtin': {
        (async () => {
          const target = data.target || 'es';
          if (!hasTranslator()) throw hookError('builtin_unavailable');
          const source = data.source || 'en';
          const availability = await window.Translator.availability({
            sourceLanguage: source,
            targetLanguage: target,
          });
          if (availability === 'available') return;
          await getTranslator(source, target);
        })()
          .then(() => post({ type: 'prepare-result', id: data.id, ok: true }))
          .catch((error) =>
            post({
              type: 'prepare-result',
              id: data.id,
              ok: false,
              code: error && error.code,
              params: (error && error.params) || [],
              error: (error && error.message) || String(error),
            })
          );
        break;
      }

      default:
        break;
    }
  });

  // Tell the content script we are alive; it answers with the current settings.
  post({ type: 'hello' });

  // Resolve the pending map on page unload so no promise hangs around.
  window.addEventListener('pagehide', () => {
    for (const [id, pending] of outgoingPending) {
      clearTimeout(pending.timer);
      pending.resolve('');
      outgoingPending.delete(id);
    }
  });
})();
