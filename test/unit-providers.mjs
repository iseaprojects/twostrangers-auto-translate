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

  await checkAsync('llm sends a translation prompt and strips quotes', async () => {
    const config = {
      ...normaliseProviders(null),
      llmUrl: 'http://localhost:11434/v1/chat/completions',
      llmModel: 'llama3.1',
    };
    const { calls, fetchJson } = recorder({ choices: [{ message: { content: '"hola"' } }] });
    const out = await PROVIDERS.llm.run({ ...base, config, text, fetchJson });
    assert.equal(out.text, 'hola');
    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.model, 'llama3.1');
    assert.equal(body.messages[0].role, 'system');
    assert.match(body.messages[0].content, new RegExp(LANGUAGE_NAMES.es));
    assert.equal(body.messages[1].content, text);
    assert.equal(calls[0].options.headers.Authorization, undefined);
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
    assert.equal(isConfigured('llm', { ...config, llmUrl: 'https://x' }), false);
    assert.equal(isConfigured('llm', { ...config, llmUrl: 'https://x', llmModel: 'm' }), true);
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
