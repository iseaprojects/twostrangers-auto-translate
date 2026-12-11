/*
 * Unit tests for the provider registry: request shapes, response parsing and
 * chain ordering. Uses an injected fetchJson, so nothing touches the network.
 *
 *   node test/unit-providers.mjs
 */

import assert from 'node:assert/strict';
import {
  PROVIDERS,
  DEFAULT_ORDER,
  normaliseProviders,
  isConfigured,
  providerChain,
  LANGUAGE_NAMES,
  LLM_APIS,
  LLM_LOCAL,
  LLM_PROTOCOLS,
  llmSettings,
  llmChatUrl,
  llmModelsRequest,
  listLlmModels,
  parseModelList,
  toBase,
  isLocalEndpoint,
} from '../extension/src/providers.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(true);
    console.log(`PASS  ${name}`);
  } catch (error) {
    results.push(false);
    console.log(`FAIL  ${name} — ${error.message}`);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`PASS  ${name}`);
  } catch (error) {
    results.push(false);
    console.log(`FAIL  ${name} — ${error.message}`);
  }
}

function recorder(payload) {
  const calls = [];
  const fetchJson = async (url, options = {}) => {
    calls.push({ url, options });
    if (payload instanceof Error) throw payload;
    return typeof payload === 'function' ? payload(url, options) : payload;
  };
  return { calls, fetchJson };
}

const base = { target: 'es', source: 'auto', config: normaliseProviders(null) };
const text = 'hey there';

(async () => {
  await checkAsync('google parses dj=1 payload and sets detected source', async () => {
    const { calls, fetchJson } = recorder({ sentences: [{ trans: 'hola' }, { trans: ' mundo' }], src: 'en' });
    const out = await PROVIDERS.google.run({ ...base, text, fetchJson });
    assert.equal(out.text, 'hola mundo');
    assert.equal(out.source, 'en');
    const url = new URL(calls[0].url);
    assert.equal(url.searchParams.get('dj'), '1');
    assert.equal(url.searchParams.get('tl'), 'es');
    assert.equal(url.searchParams.get('q'), text);
  });

  await checkAsync('google decodes HTML entities', async () => {
    const { fetchJson } = recorder({ sentences: [{ trans: 'a &amp; b &#39;c&#39;' }], src: 'en' });
    const out = await PROVIDERS.google.run({ ...base, text, fetchJson });
    assert.equal(out.text, "a & b 'c'");
  });

  await checkAsync('google rejects empty payloads', async () => {
    const { fetchJson } = recorder({ sentences: [] });
    await assert.rejects(() => PROVIDERS.google.run({ ...base, text, fetchJson }), /empty response/);
  });

  await checkAsync('google-clients5 parses array payload', async () => {
    const { calls, fetchJson } = recorder([['hola mundo', 'en']]);
    const out = await PROVIDERS['google-clients5'].run({ ...base, text, fetchJson });
    assert.equal(out.text, 'hola mundo');
    assert.equal(out.source, 'en');
    assert.match(calls[0].url, /clients5\.google\.com/);
  });

  await checkAsync('mymemory parses and rejects quota warnings', async () => {
    const ok = recorder({ responseData: { translatedText: 'hola' } });
    const out = await PROVIDERS.mymemory.run({ ...base, text, fetchJson: ok.fetchJson });
    assert.equal(out.text, 'hola');
    assert.match(ok.calls[0].url, /langpair=en%7Ces/);

    const warning = recorder({ responseData: { translatedText: 'MYMEMORY WARNING: quota' } });
    await assert.rejects(
      () => PROVIDERS.mymemory.run({ ...base, text, fetchJson: warning.fetchJson }),
      /quota/
    );
  });

  await checkAsync('mozhi reads translated-text and posts engine params', async () => {
    const { calls, fetchJson } = recorder({ 'translated-text': 'hola', source_language: 'en' });
    const out = await PROVIDERS.mozhi.run({ ...base, text, fetchJson });
    assert.equal(out.text, 'hola');
    const url = new URL(calls[0].url);
    assert.equal(url.searchParams.get('engine'), 'google');
    assert.equal(url.searchParams.get('text'), text);
    assert.equal(url.searchParams.get('to'), 'es');
  });

  await checkAsync('deepl uses the free host for :fx keys and maps targets', async () => {
    const config = { ...normaliseProviders(null), deeplKey: 'abc:fx' };
    const { calls, fetchJson } = recorder({
      translations: [{ detected_source_language: 'EN', text: 'hola' }],
    });

    for (const [target, expected] of [
      ['es', 'ES'],
      ['en', 'EN-US'],
      ['pt', 'PT-PT'],
      ['zh-CN', 'ZH'],
    ]) {
      const out = await PROVIDERS.deepl.run({ text, target, source: 'auto', config, fetchJson });
      assert.equal(out.text, 'hola');
      const body = JSON.parse(calls[calls.length - 1].options.body);
      assert.equal(body.target_lang, expected, `target ${target}`);
    }

    assert.match(calls[0].url, /api-free\.deepl\.com/);
    assert.match(calls[0].options.headers.Authorization, /DeepL-Auth-Key abc:fx/);

    const pro = recorder({ translations: [{ text: 'hola' }] });
    await PROVIDERS.deepl.run({
      text,
      target: 'es',
      source: 'auto',
      config: { ...config, deeplKey: 'plain-key' },
      fetchJson: pro.fetchJson,
    });
    assert.match(pro.calls[0].url, /api\.deepl\.com/);
  });

  await checkAsync('libretranslate posts a full body with optional key', async () => {
    const config = { ...normaliseProviders(null), libreUrl: 'https://lt.example.com/', libreKey: 'k1' };
    const { calls, fetchJson } = recorder({
      translatedText: 'hola',
      detectedLanguage: { language: 'en' },
    });
    const out = await PROVIDERS.libretranslate.run({ ...base, config, text, fetchJson });
    assert.equal(out.text, 'hola');
    assert.equal(out.source, 'en');
    assert.equal(calls[0].url, 'https://lt.example.com/translate');
    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.q, text);
    assert.equal(body.target, 'es');
    assert.equal(body.api_key, 'k1');
  });

  await checkAsync('lingva builds an encoded path', async () => {
    const config = { ...normaliseProviders(null), lingvaUrl: 'https://lingva.example.com/' };
    const { calls, fetchJson } = recorder({ translation: 'hola mundo' });
    const out = await PROVIDERS.lingva.run({
      ...base,
      config,
      text: 'hey & there',
      fetchJson,
    });
    assert.equal(out.text, 'hola mundo');
    assert.equal(
      calls[0].url,
      'https://lingva.example.com/api/v1/auto/es/hey%20%26%20there'
    );
  });

  await checkAsync('llm talks OpenAI chat completions with the preset base', async () => {
    const config = {
      ...normaliseProviders(null),
      llmApi: 'openai',
      llmKey: 'sk-test',
      llmModel: 'a-model',
    };
    const { calls, fetchJson } = recorder({ choices: [{ message: { content: '"hola"' } }] });
    const out = await PROVIDERS.llm.run({ ...base, config, text, fetchJson });
    assert.equal(out.text, 'hola');
    assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(calls[0].options.headers.Authorization, 'Bearer sk-test');
    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.model, 'a-model');
    assert.equal(body.temperature, undefined);
    assert.equal(body.messages[0].role, 'system');
    assert.match(body.messages[0].content, new RegExp(LANGUAGE_NAMES.es));
    assert.equal(body.messages[1].content, text);
  });

  await checkAsync('llm speaks Anthropic Messages with its own auth and body', async () => {
    const config = {
      ...normaliseProviders(null),
      llmApi: 'anthropic',
      llmKey: 'sk-ant',
      llmModel: 'claude-x',
    };
    const { calls, fetchJson } = recorder({ content: [{ type: 'text', text: 'hola' }] });
    const out = await PROVIDERS.llm.run({ ...base, config, text, fetchJson });
    assert.equal(out.text, 'hola');
    assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
    assert.equal(calls[0].options.headers['x-api-key'], 'sk-ant');
    assert.equal(calls[0].options.headers['anthropic-version'], '2023-06-01');
    assert.equal(calls[0].options.headers.Authorization, undefined);
    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.model, 'claude-x');
    assert.ok(body.max_tokens > 0);
    assert.match(body.system, new RegExp(LANGUAGE_NAMES.es));
    assert.equal(body.messages[0].content, text);
  });

  await checkAsync('llm speaks Gemini generateContent and skips thoughts', async () => {
    const config = {
      ...normaliseProviders(null),
      llmApi: 'gemini',
      llmKey: 'g-key',
      llmModel: 'gemini-4-x',
    };
    const payload = {
      candidates: [{ content: { parts: [{ text: 'hola' }, { thought: true, text: 'nope' }] } }],
    };
    const { calls, fetchJson } = recorder(payload);
    const out = await PROVIDERS.llm.run({ ...base, config, text, fetchJson });
    assert.equal(out.text, 'hola');
    assert.equal(
      calls[0].url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-x:generateContent'
    );
    assert.equal(calls[0].options.headers['x-goog-api-key'], 'g-key');
    const body = JSON.parse(calls[0].options.body);
    assert.match(body.systemInstruction.parts[0].text, new RegExp(LANGUAGE_NAMES.es));
    assert.equal(body.contents[0].parts[0].text, text);
  });

  await checkAsync('llm-local runs a keyless runtime and ignores cloud fields', async () => {
    const config = {
      ...normaliseProviders(null),
      localApi: 'ollama',
      localModel: 'llama3.1',
      llmApi: 'openai',
      llmModel: 'cloud-model',
    };
    const { calls, fetchJson } = recorder({ choices: [{ message: { content: 'hola' } }] });
    const out = await PROVIDERS['llm-local'].run({ ...base, config, text, fetchJson });
    assert.equal(out.text, 'hola');
    assert.equal(calls[0].url, 'http://localhost:11434/v1/chat/completions');
    assert.equal(calls[0].options.headers.Authorization, undefined);
    assert.equal(JSON.parse(calls[0].options.body).model, 'llama3.1');
  });

  await checkAsync('llm refuses to call a keyed API without a key', async () => {
    const config = { ...normaliseProviders(null), llmApi: 'groq', llmModel: 'm' };
    const { fetchJson } = recorder({});
    await assert.rejects(
      () => PROVIDERS.llm.run({ ...base, config, text, fetchJson }),
      (error) => error.code === 'no_key'
    );
  });

  await checkAsync('OpenCode Zen preset splits chat and catalogue roots', async () => {
    const config = {
      ...normaliseProviders(null),
      llmApi: 'opencode',
      llmKey: 'oc_sk_test',
      llmModel: 'kimi-k3',
    };
    const settings = llmSettings(config, 'cloud');
    assert.equal(llmChatUrl(settings), 'https://opencode.ai/inference/openai/v1/chat/completions');
    const request = llmModelsRequest(config, 'cloud');
    assert.equal(request.url, 'https://opencode.ai/inference/v1/models');
    assert.equal(request.headers.Authorization, 'Bearer oc_sk_test');
  });

  await checkAsync('OpenCode Go preset adds its required session header', async () => {
    const config = {
      ...normaliseProviders(null),
      llmApi: 'opencode-go',
      llmKey: 'oc_sk_go',
      llmModel: 'kimi-k3',
      llmSession: 'tsx-unit-test',
    };
    const { calls, fetchJson } = recorder({ choices: [{ message: { content: 'hola' } }] });
    await PROVIDERS.llm.run({ ...base, config, text, fetchJson });
    assert.equal(
      calls[0].url,
      'https://opencode.ai/inference/go/openai/v1/chat/completions'
    );
    assert.equal(calls[0].options.headers['x-opencode-session'], 'tsx-unit-test');
    assert.equal(calls[0].options.headers.Authorization, 'Bearer oc_sk_go');

    const request = llmModelsRequest(config, 'cloud');
    assert.equal(request.url, 'https://opencode.ai/inference/go/v1/models');
    assert.equal(request.headers['x-opencode-session'], 'tsx-unit-test');
  });

  await checkAsync('llm model requests follow the selected protocol', async () => {
    const anthropic = llmModelsRequest(
      { ...normaliseProviders(null), llmApi: 'anthropic', llmKey: 'k' },
      'cloud'
    );
    assert.equal(anthropic.url, 'https://api.anthropic.com/v1/models');
    assert.equal(anthropic.headers['x-api-key'], 'k');

    const gemini = llmModelsRequest(
      { ...normaliseProviders(null), llmApi: 'gemini', llmKey: 'k' },
      'cloud'
    );
    assert.equal(gemini.url, 'https://generativelanguage.googleapis.com/v1beta/models');
    assert.equal(gemini.headers['x-goog-api-key'], 'k');

    const local = llmModelsRequest(
      { ...normaliseProviders(null), localApi: 'lmstudio', localModel: 'm' },
      'local'
    );
    assert.equal(local.url, 'http://localhost:1234/v1/models');
  });

  await checkAsync('a pasted full endpoint is normalised to a base URL', async () => {
    const config = {
      ...normaliseProviders(null),
      llmApi: 'custom',
      llmUrl: 'https://gateway.example.com/v1/chat/completions',
      llmModel: 'm',
    };
    const { calls, fetchJson } = recorder({ choices: [{ message: { content: 'hola' } }] });
    await PROVIDERS.llm.run({ ...base, config, text, fetchJson });
    assert.equal(calls[0].url, 'https://gateway.example.com/v1/chat/completions');
    assert.equal(toBase('https://gateway.example.com/v1/chat/completions'), 'https://gateway.example.com/v1');
    assert.equal(isLocalEndpoint('http://127.0.0.1:11434/v1'), true);
    assert.equal(isLocalEndpoint('https://api.openai.com/v1'), false);
  });

  await checkAsync('listLlmModels reads every catalogue shape and filters embeddings', async () => {
    const config = { ...normaliseProviders(null), llmApi: 'openai', llmKey: 'k' };
    const openai = recorder({
      data: [{ id: 'b-model' }, { id: 'a-model', name: 'A model' }, { id: 'a-model' }],
    });
    const models = await listLlmModels({ config, kind: 'cloud', fetchJson: openai.fetchJson });
    assert.deepEqual(models.map((model) => model.id), ['a-model', 'b-model']);
    assert.equal(models[0].label, 'A model');

    assert.deepEqual(
      parseModelList({ models: [{ name: 'models/gemini-4-x', displayName: 'Gemini 4 X' }] }),
      [{ id: 'gemini-4-x', label: 'Gemini 4 X' }]
    );
    assert.deepEqual(
      parseModelList({ data: [{ id: 'text-embedding-3', type: 'embedding' }, { id: 'chat', type: 'chat' }] }),
      [{ id: 'chat', label: 'chat' }]
    );
    assert.deepEqual(
      parseModelList({
        models: [
          { name: 'models/embed-x', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/gem-chat', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
      [{ id: 'gem-chat', label: 'gem-chat' }]
    );
    assert.deepEqual(
      parseModelList({ data: [{ id: 'gpt-4o-mini-tts' }, { id: 'o-chat' }] }).map((model) => model.id),
      ['o-chat']
    );

    const missingKey = { ...config, llmKey: '' };
    await assert.rejects(
      () => listLlmModels({ config: missingKey, kind: 'cloud', fetchJson: openai.fetchJson }),
      (error) => error.code === 'no_key'
    );
  });

  check('legacy single-LLM settings migrate into the right group', () => {
    const local = normaliseProviders({
      llmUrl: 'http://localhost:11434/v1/chat/completions',
      llmModel: 'llama3.1',
    });
    assert.equal(local.localApi, 'custom');
    assert.equal(local.localUrl, 'http://localhost:11434/v1');
    assert.equal(local.localModel, 'llama3.1');
    assert.equal(local.llmModel, '');

    const remote = normaliseProviders({
      llmUrl: 'https://gateway.example.com/v1/chat/completions',
      llmModel: 'm',
      llmKey: 'k',
    });
    assert.equal(remote.llmApi, 'custom');
    assert.equal(remote.llmUrl, 'https://gateway.example.com/v1');
    assert.equal(remote.llmModel, 'm');

    assert.equal(normaliseProviders({ llmApi: 'groq' }).llmApi, 'groq');
    assert.equal(normaliseProviders({ llmApi: 'bogus' }).llmApi, 'openai');
  });

  check('LLM presets are data-valid', () => {
    for (const list of [LLM_APIS, LLM_LOCAL]) {
      const ids = list.map((preset) => preset.id);
      assert.equal(new Set(ids).size, ids.length, 'duplicate preset id');
      for (const preset of list) {
        assert.ok(preset.name, `${preset.id} needs a name`);
        assert.ok(LLM_PROTOCOLS[preset.api], `${preset.id} has an unknown protocol`);
        assert.equal(typeof preset.needsKey, 'boolean', `${preset.id} needs needsKey`);
        if (preset.base) assert.ok(/^https?:\/\//.test(preset.base), `${preset.id} base must be a URL`);
      }
      assert.equal(ids[ids.length - 1], 'custom', 'custom endpoint must stay last');
    }
    assert.ok(LLM_LOCAL.every((preset) => !preset.base || preset.base.startsWith('http://localhost')));
  });

  check('normaliseProviders fills defaults and keeps a custom order', () => {
    const config = normaliseProviders(null);
    assert.deepEqual(config.order, DEFAULT_ORDER);
    assert.ok(config.order.every((id) => config.enabled[id] === true));

    const custom = normaliseProviders({ order: ['deepl', 'nope', 'google'], enabled: { deepl: false } });
    assert.equal(custom.order[0], 'deepl');
    assert.equal(custom.order[1], 'google');
    assert.equal(custom.order.includes('nope'), false);
    assert.equal(custom.order.length, DEFAULT_ORDER.length);
    assert.equal(custom.enabled.deepl, false);
    assert.equal(custom.enabled.google, true);
  });

  check('isConfigured gates keyed and self-hosted providers', () => {
    const config = normaliseProviders(null);
    assert.equal(isConfigured('google', config), true);
    assert.equal(isConfigured('deepl', config), false);
    assert.equal(isConfigured('deepl', { ...config, deeplKey: 'x' }), true);
    assert.equal(isConfigured('libretranslate', config), false);
    assert.equal(isConfigured('libretranslate', { ...config, libreUrl: 'https://x' }), true);
    assert.equal(isConfigured('llm', config), false);
    assert.equal(isConfigured('llm', { ...config, llmKey: 'k' }), false);
    assert.equal(isConfigured('llm', { ...config, llmKey: 'k', llmModel: 'm' }), true);
    assert.equal(isConfigured('llm', { ...config, llmApi: 'custom', llmModel: 'm' }), false);
    assert.equal(isConfigured('llm-local', config), false);
    assert.equal(isConfigured('llm-local', { ...config, localModel: 'm' }), true);
  });

  check('providerChain respects order, toggles and configuration', () => {
    const config = normaliseProviders(null);
    const chain = providerChain(config);
    assert.deepEqual(chain, ['google', 'google-clients5', 'mymemory', 'mozhi']);

    const tuned = normaliseProviders({
      order: ['mymemory', 'google', 'deepl'],
      enabled: { google: false },
      deeplKey: 'k',
    });
    assert.deepEqual(providerChain(tuned), ['mymemory', 'deepl', 'google-clients5', 'mozhi']);
  });

  const failed = results.filter((ok) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})();
