/*
 * TwoStrangers Auto-Translate — service worker.
 *
 * Runs the translation chain defined in providers.js: public endpoints first,
 * then whatever the user configured (DeepL, LibreTranslate, Lingva, an LLM).
 * Results are cached and each provider failure is isolated, so a dead service
 * never blocks the message.
 */

import './i18n.js';
import {
  PROVIDERS,
  DEFAULT_PROVIDERS,
  normaliseProviders,
  providerChain,
  isConfigured,
  listLlmModels,
} from './providers.js';

const t = (key, substitutions) =>
  globalThis.tsxI18n ? globalThis.tsxI18n.t(key, substitutions) : key;

const CACHE_LIMIT = 800;
const MIN_INTERVAL = 120; // ms between outbound requests
const REQUEST_TIMEOUT = 8000;
const CHAIN_DEADLINE = 16000;
const CONFIG_TTL = 1500;

const cache = new Map();

/* ---------------------------------------------------------------- cache -- */

function cacheGet(key) {
  const hit = cache.get(key);
  if (hit === undefined) return undefined;
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function cacheSet(key, value) {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

/* --------------------------------------------------------------- config -- */

let configCache = { value: null, at: 0 };
let sessionId = '';

/*
 * OpenCode Go requires a stable `x-opencode-session` on every request. One id
 * per install, generated once and kept in local storage, gives it something
 * stable without inventing a new conversation for each message.
 */
async function ensureSession() {
  if (sessionId) return sessionId;
  try {
    const stored = await chrome.storage.local.get({ llmSession: '' });
    if (typeof stored.llmSession === 'string' && stored.llmSession) {
      sessionId = stored.llmSession;
    } else {
      const random =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      sessionId = `tsx-${random}`;
      await chrome.storage.local.set({ llmSession: sessionId });
    }
  } catch {
    sessionId = sessionId || 'tsx-extension';
  }
  return sessionId;
}

async function getConfig() {
  if (configCache.value && Date.now() - configCache.at < CONFIG_TTL) return configCache.value;
  let stored = {};
  try {
    stored = await chrome.storage.sync.get({ providers: DEFAULT_PROVIDERS });
  } catch {
    stored = {};
  }
  const value = normaliseProviders(stored.providers);
  value.llmSession = await ensureSession();
  configCache = { value, at: Date.now() };
  return value;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.providers) configCache = { value: null, at: 0 };
});

/* ---------------------------------------------------------------- fetch -- */

const ERROR_KEYS = {
  empty: 'errEmptyResponse',
  quota: 'errQuota',
  no_url: 'errNoUrl',
  no_config: 'errNoConfig',
  no_key: 'errNoKey',
  no_models: 'errNoModels',
  timeout: 'errTimeout',
  network: 'errNetwork',
  not_json: 'errNotJson',
  bad_json: 'errBadJson',
};

function errorText(error) {
  if (!error) return t('errTranslate');
  if (error.code && ERROR_KEYS[error.code]) return t(ERROR_KEYS[error.code]);
  if (error.status) return t('errHttp', [String(error.status)]);
  return error.message || String(error);
}

async function fetchJson(url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
      headers: { Accept: 'application/json', ...(options.headers || {}) },
    });
  } catch (error) {
    const wrapped = new Error('network');
    wrapped.code = error && error.name === 'TimeoutError' ? 'timeout' : 'network';
    throw wrapped;
  }

  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('json')) {
    const error = new Error('not JSON');
    error.code = 'not_json';
    throw error;
  }
  try {
    return await response.json();
  } catch {
    const error = new Error('invalid JSON');
    error.code = 'bad_json';
    throw error;
  }
}

/* ---------------------------------------------------------------- rate -- */

let nextSlot = 0;
let chainQueue = Promise.resolve();

function schedule(task) {
  const run = chainQueue.then(async () => {
    const now = Date.now();
    const wait = Math.max(0, nextSlot - now);
    nextSlot = Math.max(now, nextSlot) + MIN_INTERVAL;
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    return task();
  });
  chainQueue = run.catch(() => {});
  return run;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------ translate -- */

function normaliseLang(tag) {
  return typeof tag === 'string' && tag ? tag.split('-')[0].toLowerCase() : 'auto';
}

async function runChain(text, target, source, config) {
  const chain = providerChain(config);
  if (!chain.length) {
    throw new Error(t('errNoProviders'));
  }

  const errors = [];
  const deadline = Date.now() + CHAIN_DEADLINE;

  for (const id of chain) {
    if (Date.now() > deadline) {
      errors.push(t('errChainDeadline'));
      break;
    }
    try {
      const result = await schedule(() =>
        PROVIDERS[id].run({ text, target, source, config, fetchJson })
      );
      if (!result || typeof result.text !== 'string' || !result.text.trim()) {
        const error = new Error('empty');
        error.code = 'empty';
        throw error;
      }
      return { ...result, provider: id };
    } catch (error) {
      errors.push(`${PROVIDERS[id].name}: ${errorText(error)}`);
      if (error && error.status === 429) await sleep(600);
    }
  }

  const detail = errors.join(' · ');
  const error = new Error(t('errTranslateFailed', [detail]));
  error.detail = detail;
  throw error;
}

async function translate({ text, target, source = 'auto' }) {
  const clean = typeof text === 'string' ? text : '';
  if (!clean.trim()) return { ok: true, text: clean, source, same: true };
  if (!target) throw new Error(t('errNoTarget'));

  const config = await getConfig();
  const key = `${target}|${source}|${clean}`;
  const cached = cacheGet(key);
  if (cached) {
    return { ok: true, ...cached, cached: true, same: cached.source === target };
  }

  const result = await runChain(clean, target, source, config);
  const same =
    normaliseLang(result.source) === normaliseLang(target) ||
    result.text.trim().toLowerCase() === clean.trim().toLowerCase();

  const payload = {
    text: result.text,
    source: result.source,
    provider: result.provider,
  };
  cacheSet(key, payload);
  return { ok: true, ...payload, same };
}

/* ---------------------------------------------------------- diagnostics -- */

async function diagnose({ text = 'The quick brown fox jumps over the lazy dog.', target = 'es' }) {
  const config = await getConfig();
  const results = [];

  for (const id of config.order) {
    const provider = PROVIDERS[id];
    if (!provider) continue;
    const enabled = config.enabled[id] !== false;
    const configured = isConfigured(id, config);

    if (!enabled || !configured) {
      results.push({
        id,
        name: provider.name,
        skipped: true,
        reason: !enabled ? 'disabled' : 'unconfigured',
      });
      continue;
    }

    const started = Date.now();
    try {
      const output = await PROVIDERS[id].run({
        text,
        target,
        source: 'auto',
        config,
        fetchJson,
      });
      results.push({
        id,
        name: provider.name,
        ok: true,
        ms: Date.now() - started,
        text: output.text,
        source: output.source,
      });
    } catch (error) {
      results.push({
        id,
        name: provider.name,
        ok: false,
        ms: Date.now() - started,
        error: errorText(error),
      });
    }
  }

  return { ok: true, results };
}

/* ---------------------------------------------------------------- models -- */

async function listModels({ provider }) {
  const kind = provider === 'llm-local' ? 'local' : 'cloud';
  const config = await getConfig();
  try {
    const models = await listLlmModels({ config, kind, fetchJson });
    return { ok: true, models };
  } catch (error) {
    return { ok: false, error: errorText(error), code: error && error.code };
  }
}

/* -------------------------------------------------------------- commands -- */

// Keyboard shortcuts (chrome://extensions/shortcuts) all funnel through here so
// the command path and the panel share one implementation.
const FLAG_DEFAULTS = {
  enabled: true,
  translateOutgoing: false,
  showOriginal: false,
};

async function toggleFlag(key) {
  if (!(key in FLAG_DEFAULTS)) return null;
  const stored = await chrome.storage.sync.get({ [key]: FLAG_DEFAULTS[key] });
  const value = !stored[key];
  await chrome.storage.sync.set({ [key]: value });
  return value;
}

chrome.commands.onCommand.addListener(async (command) => {
  const key = {
    'toggle-translation': 'enabled',
    'toggle-outgoing': 'translateOutgoing',
    'toggle-original': 'showOriginal',
  }[command];
  if (key) await toggleFlag(key);
});

/* ------------------------------------------------------------- messaging -- */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  if (message.type === 'translate') {
    translate(message)
      .then(sendResponse)
      .catch((error) =>
        sendResponse({ ok: false, error: (error && error.message) || String(error) })
      );
    return true;
  }

  if (message.type === 'diagnose') {
    diagnose(message)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: String(error) }))
    return true;
  }

  if (message.type === 'models') {
    listModels(message)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message.type === 'toggle') {
    toggleFlag(message.key)
      .then((value) => sendResponse({ ok: true, value }))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message.type === 'ping') {
    sendResponse({ ok: true, cached: cache.size });
    return false;
  }

  return false;
});
