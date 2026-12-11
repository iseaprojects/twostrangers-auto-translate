/*
 * Translation providers for TwoStrangers Auto-Translate.
 *
 * Each provider is a small adapter with a single job: take text and return
 * { text, source }. The service worker tries them in the user's order.
 *
 *   Public (no key) : Google (two mirrors), MyMemory, Mozhi
 *   Keyed           : DeepL, cloud LLM APIs (OpenAI, Anthropic, Gemini…)
 *   Self-hosted     : LibreTranslate, Lingva, local LLM runtimes
 *
 * Adapters receive `fetchJson`, which the service worker implements with a
 * timeout and structured error. Tests inject their own stub.
 */

export const LANGUAGE_NAMES = {
  es: 'Spanish',
  en: 'English',
  pt: 'Portuguese',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  ru: 'Russian',
  uk: 'Ukrainian',
  pl: 'Polish',
  nl: 'Dutch',
  tr: 'Turkish',
  ar: 'Arabic',
  hi: 'Hindi',
  id: 'Indonesian',
  vi: 'Vietnamese',
  th: 'Thai',
  ja: 'Japanese',
  ko: 'Korean',
  'zh-CN': 'Chinese (Simplified)',
  zh: 'Chinese (Simplified)',
  he: 'Hebrew',
  el: 'Greek',
  ro: 'Romanian',
  sv: 'Swedish',
  cs: 'Czech',
  fil: 'Filipino',
};

const normaliseLang = (tag) => (typeof tag === 'string' && tag ? tag.split('-')[0].toLowerCase() : 'auto');

/* ------------------------------------------------------------- helpers -- */

function decodeEntities(value) {
  return String(value)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function deeplTarget(target) {
  const base = normaliseLang(target);
  if (base === 'en') return 'EN-US';
  if (base === 'pt') return 'PT-PT';
  if (base === 'zh') return 'ZH';
  return base.toUpperCase();
}

/*
 * Provider failures carry a `code`; the service worker turns it into a
 * localized message. The English text is the source string and stays readable
 * in tests and logs.
 */
function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/* ----------------------------------------------------------------- LLMs -- */

/*
 * LLM support is table-driven. A preset declares only where the API lives and
 * which wire protocol it speaks; the models are never listed in code, because
 * every provider ships new ids every few weeks. The options page asks each API
 * for its own catalogue (`listLlmModels`) and the model field stays free text,
 * so an unknown or brand-new id can always be typed by hand.
 *
 * Adding a provider is one entry in LLM_APIS or LLM_LOCAL.
 */

export const LLM_PROTOCOLS = {
  openai: {
    chatPath: '/chat/completions',
    modelsPath: '/models',
  },
  anthropic: {
    chatPath: '/messages',
    modelsPath: '/models',
    version: '2023-06-01',
  },
  gemini: {
    chatPath: '/models/{model}:generateContent',
    modelsPath: '/models',
  },
};

export const LLM_APIS = [
  {
    id: 'openai',
    name: 'OpenAI',
    api: 'openai',
    base: 'https://api.openai.com/v1',
    needsKey: true,
    docs: 'https://platform.openai.com/docs/models',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    api: 'anthropic',
    base: 'https://api.anthropic.com/v1',
    needsKey: true,
    docs: 'https://docs.claude.com/en/docs/about-claude/models/overview',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    api: 'gemini',
    base: 'https://generativelanguage.googleapis.com/v1beta',
    needsKey: true,
    docs: 'https://ai.google.dev/gemini-api/docs/models',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    api: 'openai',
    base: 'https://api.deepseek.com',
    needsKey: true,
    docs: 'https://api-docs.deepseek.com/quick_start/pricing',
  },
  {
    id: 'mistral',
    name: 'Mistral',
    api: 'openai',
    base: 'https://api.mistral.ai/v1',
    needsKey: true,
    docs: 'https://docs.mistral.ai/getting-started/models/models_overview/',
  },
  {
    id: 'groq',
    name: 'Groq',
    api: 'openai',
    base: 'https://api.groq.com/openai/v1',
    needsKey: true,
    docs: 'https://console.groq.com/docs/models',
  },
  {
    id: 'xai',
    name: 'xAI',
    api: 'openai',
    base: 'https://api.x.ai/v1',
    needsKey: true,
    docs: 'https://docs.x.ai/docs/models',
  },
  {
    id: 'together',
    name: 'Together AI',
    api: 'openai',
    base: 'https://api.together.xyz/v1',
    needsKey: true,
    docs: 'https://docs.together.ai/docs/serverless-models',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    api: 'openai',
    base: 'https://openrouter.ai/api/v1',
    needsKey: true,
    docs: 'https://openrouter.ai/models',
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    api: 'openai',
    base: 'https://api.cerebras.ai/v1',
    needsKey: true,
    docs: 'https://inference-docs.cerebras.ai/models/overview',
  },
  {
    id: 'opencode',
    name: 'OpenCode Zen',
    api: 'openai',
    base: 'https://opencode.ai/inference/openai/v1',
    modelsUrl: 'https://opencode.ai/inference/v1/models',
    needsKey: true,
    docs: 'https://opencode.ai/docs/console/models/',
  },
  {
    id: 'opencode-go',
    name: 'OpenCode Go',
    api: 'openai',
    base: 'https://opencode.ai/inference/go/openai/v1',
    modelsUrl: 'https://opencode.ai/inference/go/v1/models',
    needsKey: true,
    headers: { 'x-opencode-session': '{session}' },
    docs: 'https://opencode.ai/docs/console/go/',
  },
  {
    id: 'custom',
    name: 'Custom endpoint',
    api: 'openai',
    base: '',
    needsKey: false,
  },
];

export const LLM_LOCAL = [
  {
    id: 'ollama',
    name: 'Ollama',
    api: 'openai',
    base: 'http://localhost:11434/v1',
    needsKey: false,
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    api: 'openai',
    base: 'http://localhost:1234/v1',
    needsKey: false,
  },
  {
    id: 'llamacpp',
    name: 'llama.cpp',
    api: 'openai',
    base: 'http://localhost:9931/v1',
    needsKey: false,
  },
  {
    id: 'vllm',
    name: 'vLLM',
    api: 'openai',
    base: 'http://localhost:8000/v1',
    needsKey: false,
  },
  {
    id: 'localai',
    name: 'LocalAI',
    api: 'openai',
    base: 'http://localhost:8080/v1',
    needsKey: false,
  },
  {
    id: 'jan',
    name: 'Jan',
    api: 'openai',
    base: 'http://localhost:1337/v1',
    needsKey: false,
  },
  {
    id: 'custom',
    name: 'Custom endpoint',
    api: 'openai',
    base: '',
    needsKey: false,
  },
];

const trim = (value) => (typeof value === 'string' ? value.trim() : '');

/** Normalises a base URL (or a pasted full endpoint) to an API root. */
export function toBase(value) {
  return trim(value)
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|completions|messages|models)$/i, '')
    .replace(/:generateContent$/i, '');
}

export function isLocalEndpoint(value) {
  try {
    const host = new URL(trim(value)).hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  } catch {
    return false;
  }
}

export function llmPresets(kind = 'cloud') {
  return kind === 'local' ? LLM_LOCAL : LLM_APIS;
}

export function llmPreset(kind, id) {
  const list = llmPresets(kind);
  return list.find((preset) => preset.id === id) || list[0];
}

/**
 * Resolves the stored fields into a usable endpoint. Empty overrides fall back
 * to the preset, so switching preset is lossless and the defaults can be fixed
 * in one place.
 */
export function llmSettings(config, kind = 'cloud') {
  const local = kind === 'local';
  const prefix = local ? 'local' : 'llm';
  const preset = llmPreset(kind, trim(config[`${prefix}Api`]));
  const base = toBase(trim(config[`${prefix}Url`]) || preset.base);
  const protocol = trim(config[`${prefix}Protocol`]) || preset.api;
  const model = trim(config[`${prefix}Model`]).replace(/^models\//, '');
  const key = trim(config[`${prefix}Key`]);
  const session = trim(config.llmSession) || 'tsx-extension';
  return { preset, base, protocol, model, key, session, kind: local ? 'local' : 'cloud' };
}

function llmHeaders(settings, json = false) {
  const headers = {};
  if (json) headers['Content-Type'] = 'application/json';
  if (settings.key) {
    if (settings.protocol === 'anthropic') headers['x-api-key'] = settings.key;
    else if (settings.protocol === 'gemini') headers['x-goog-api-key'] = settings.key;
    else headers.Authorization = `Bearer ${settings.key}`;
  }
  if (settings.protocol === 'anthropic') {
    headers['anthropic-version'] = LLM_PROTOCOLS.anthropic.version;
  }
  // Some gateways need an extra header; presets declare it and `{session}` is
  // replaced with a stable per-install id (OpenCode Go requires one).
  for (const [name, value] of Object.entries(settings.preset.headers || {})) {
    headers[name] = String(value).replace('{session}', settings.session);
  }
  return headers;
}

export function llmChatUrl(settings) {
  const protocol = LLM_PROTOCOLS[settings.protocol] || LLM_PROTOCOLS.openai;
  return settings.base + protocol.chatPath.replace('{model}', encodeURIComponent(settings.model));
}

/** Request needed to read the API's own model catalogue. */
export function llmModelsRequest(config, kind = 'cloud') {
  const settings = llmSettings(config, kind);
  if (!settings.base) throw fail('no_url', 'no URL configured');
  if (settings.preset.needsKey && !settings.key) throw fail('no_key', 'no API key configured');
  const protocol = LLM_PROTOCOLS[settings.protocol] || LLM_PROTOCOLS.openai;
  return {
    url: settings.preset.modelsUrl || settings.base + protocol.modelsPath,
    headers: llmHeaders(settings),
  };
}

/** Parses the common model-list shapes (OpenAI, Anthropic, Gemini, arrays). */
export function parseModelList(data) {
  const rows = [];
  // Chat is the only thing this extension can call; keep the suggestions clean
  // when an API mixes in embeddings, speech or image models.
  const notChat = /embedding|embed-|whisper|(^|[-_/])tts|dall-e|moderation|rerank|realtime/i;
  const push = (id, label) => {
    const value = trim(id).replace(/^models\//, '');
    if (!value || notChat.test(value)) return;
    const name = trim(label).replace(/^models\//, '');
    rows.push({ id: value, label: name || value });
  };
  const fromItem = (item) => {
    if (typeof item === 'string') return push(item, item);
    if (!item || typeof item !== 'object') return;
    const type = trim(item.type || item.object).toLowerCase();
    if (['embedding', 'embeddings', 'image', 'audio', 'moderation', 'rerank'].includes(type)) return;
    if (
      Array.isArray(item.supportedGenerationMethods) &&
      !item.supportedGenerationMethods.includes('generateContent')
    ) {
      return;
    }
    push(item.id || item.name, item.display_name || item.displayName || item.name || item.id);
  };

  if (Array.isArray(data)) data.forEach(fromItem);
  else if (data && Array.isArray(data.data)) data.data.forEach(fromItem);
  else if (data && Array.isArray(data.models)) data.models.forEach(fromItem);

  const seen = new Set();
  const models = [];
  for (const row of rows.sort((a, b) => a.id.localeCompare(b.id))) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    models.push(row);
  }
  return models;
}

export async function listLlmModels({ config, kind = 'cloud', fetchJson }) {
  const request = llmModelsRequest(config, kind);
  const data = await fetchJson(request.url, { headers: request.headers });
  const models = parseModelList(data);
  if (!models.length) throw fail('no_models', 'no models returned');
  return models;
}

function llmConfigured(config, kind) {
  const settings = llmSettings(config, kind);
  return !!settings.base && !!settings.model && (!settings.preset.needsKey || !!settings.key);
}

function llmText(data, protocol) {
  if (protocol === 'anthropic') {
    const blocks = data && Array.isArray(data.content) ? data.content : [];
    return blocks.map((block) => (block && typeof block.text === 'string' ? block.text : '')).join('');
  }
  if (protocol === 'gemini') {
    const candidates = data && Array.isArray(data.candidates) ? data.candidates : [];
    const content = candidates[0] && candidates[0].content;
    const parts = content && Array.isArray(content.parts) ? content.parts : [];
    return parts
      .filter((part) => part && part.thought !== true)
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('');
  }
  const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  const content = choice && (choice.message ? choice.message.content : choice.text);
  if (Array.isArray(content)) {
    return content.map((part) => (part && typeof part.text === 'string' ? part.text : '')).join('');
  }
  return typeof content === 'string' ? content : '';
}

async function runLlm({ text, target, config, fetchJson, kind }) {
  const settings = llmSettings(config, kind);
  if (!settings.base) throw fail('no_url', 'no URL configured');
  if (!settings.model) throw fail('no_config', 'no model configured');
  if (settings.preset.needsKey && !settings.key) throw fail('no_key', 'no API key configured');

  const language = LANGUAGE_NAMES[target] || LANGUAGE_NAMES[normaliseLang(target)] || target;
  const system =
    'You are a translation engine for a live chat. Translate the user message into ' +
    `${language}. Reply with the translation only: no quotes, no notes, no explanations. ` +
    'Keep emojis, slang and tone. If the text is already in that language, repeat it unchanged.';

  let body;
  if (settings.protocol === 'anthropic') {
    body = {
      model: settings.model,
      max_tokens: 2048,
      system,
      messages: [{ role: 'user', content: text }],
    };
  } else if (settings.protocol === 'gemini') {
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text }] }],
    };
  } else {
    body = {
      model: settings.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: text },
      ],
    };
  }

  const data = await fetchJson(llmChatUrl(settings), {
    method: 'POST',
    headers: llmHeaders(settings, true),
    body: JSON.stringify(body),
  });

  let translated = llmText(data, settings.protocol);
  if (typeof translated !== 'string' || !translated.trim()) throw fail('empty', 'empty response');
  translated = translated.trim().replace(/^["'“”](.*)["'“”]$/s, '$1').trim();
  return { text: translated, source: 'auto' };
}

/* ------------------------------------------------------------- providers -- */

export const PROVIDERS = {
  google: {
    name: 'Google',
    kind: 'public',
    description: 'Google Translate public endpoint (gtx). Fast, no key.',
    async run({ text, target, source, fetchJson }) {
      const url = new URL('https://translate.googleapis.com/translate_a/single');
      url.searchParams.set('client', 'gtx');
      url.searchParams.set('sl', source || 'auto');
      url.searchParams.set('tl', target);
      url.searchParams.set('dt', 't');
      url.searchParams.set('dj', '1');
      url.searchParams.set('q', text);

      const data = await fetchJson(url.toString());
      let translated = '';
      if (data && Array.isArray(data.sentences)) {
        for (const part of data.sentences) {
          if (part && typeof part.trans === 'string') translated += part.trans;
        }
      } else if (Array.isArray(data) && Array.isArray(data[0])) {
        for (const part of data[0]) {
          if (Array.isArray(part) && typeof part[0] === 'string') translated += part[0];
        }
      }
      if (!translated) throw fail('empty', 'empty response');
      return {
        text: decodeEntities(translated),
        source: normaliseLang((data && data.src) || source),
      };
    },
  },

  'google-clients5': {
    name: 'Google (clients5)',
    kind: 'public',
    description: 'Google mirror used by the default Chrome translation extension.',
    async run({ text, target, source, fetchJson }) {
      const url = new URL('https://clients5.google.com/translate_a/t');
      url.searchParams.set('client', 'dict-chrome-ex');
      url.searchParams.set('sl', source || 'auto');
      url.searchParams.set('tl', target);
      url.searchParams.set('q', text);

      const data = await fetchJson(url.toString());
      const row = Array.isArray(data) ? data[0] : null;
      const translated = Array.isArray(row) ? row[0] : typeof row === 'string' ? row : '';
      if (!translated) throw fail('empty', 'empty response');
      return {
        text: decodeEntities(translated),
        source: normaliseLang(Array.isArray(row) && typeof row[1] === 'string' ? row[1] : source),
      };
    },
  },

  mymemory: {
    name: 'MyMemory',
    kind: 'public',
    description: 'Public API with a daily quota per IP. Good as a fallback.',
    async run({ text, target, source, fetchJson }) {
      const from = source && source !== 'auto' ? normaliseLang(source) : 'en';
      const url = new URL('https://api.mymemory.translated.net/get');
      url.searchParams.set('q', text);
      url.searchParams.set('langpair', `${from}|${normaliseLang(target)}`);

      const data = await fetchJson(url.toString());
      const translated = data && data.responseData && data.responseData.translatedText;
      if (!translated || typeof translated !== 'string') throw fail('empty', 'empty response');
      if (/MYMEMORY WARNING/i.test(translated)) throw fail('quota', 'quota exhausted');
      return { text: decodeEntities(translated), source: source || from };
    },
  },

  mozhi: {
    name: 'Mozhi',
    kind: 'public',
    description: 'Free front end (Lingva-style) with public instances. URL configurable.',
    configKeys: ['mozhiUrl'],
    async run({ text, target, source, fetchJson, config }) {
      const base = (config.mozhiUrl || 'https://mozhi.aryak.me').replace(/\/+$/, '');
      const url = new URL(`${base}/api/translate`);
      url.searchParams.set('engine', 'google');
      url.searchParams.set('from', source || 'auto');
      url.searchParams.set('to', normaliseLang(target));
      url.searchParams.set('text', text);

      const data = await fetchJson(url.toString());
      const translated =
        (data && (data['translated-text'] || data.translated_text)) || '';
      if (!translated) throw fail('empty', 'empty response');
      return { text: decodeEntities(translated), source: normaliseLang(data.source_language || source) };
    },
  },

  deepl: {
    name: 'DeepL',
    kind: 'key',
    description: 'High quality for European languages. Free key: 500,000 characters/month.',
    configKeys: ['deeplKey'],
    isConfigured: (config) => !!(config.deeplKey || '').trim(),
    async run({ text, target, fetchJson, config }) {
      const key = (config.deeplKey || '').trim();
      const host = key.endsWith(':fx') ? 'api-free.deepl.com' : 'api.deepl.com';
      const data = await fetchJson(`https://${host}/v2/translate`, {
        method: 'POST',
        headers: {
          Authorization: `DeepL-Auth-Key ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: [text],
          target_lang: deeplTarget(target),
          preserve_formatting: true,
        }),
      });
      const first = data && Array.isArray(data.translations) ? data.translations[0] : null;
      if (!first || typeof first.text !== 'string' || !first.text) throw fail('empty', 'empty response');
      return { text: first.text, source: normaliseLang(first.detected_source_language || 'auto') };
    },
  },

  libretranslate: {
    name: 'LibreTranslate',
    kind: 'selfhosted',
    description: 'Free and self-hostable. Accepts your own URL and an optional key.',
    configKeys: ['libreUrl', 'libreKey'],
    isConfigured: (config) => !!(config.libreUrl || '').trim(),
    async run({ text, target, source, fetchJson, config }) {
      const base = (config.libreUrl || '').trim().replace(/\/+$/, '');
      if (!base) throw fail('no_url', 'no URL configured');
      const body = {
        q: text,
        source: source || 'auto',
        target: normaliseLang(target),
        format: 'text',
      };
      if ((config.libreKey || '').trim()) body.api_key = config.libreKey.trim();

      const data = await fetchJson(`${base}/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!data || typeof data.translatedText !== 'string' || !data.translatedText) {
        throw fail('empty', 'empty response');
      }
      const detected = data.detectedLanguage && data.detectedLanguage.language;
      return { text: data.translatedText, source: normaliseLang(detected || source) };
    },
  },

  lingva: {
    name: 'Lingva',
    kind: 'selfhosted',
    description: 'Free Google front end. Needs your own instance: public ones are down.',
    configKeys: ['lingvaUrl'],
    isConfigured: (config) => !!(config.lingvaUrl || '').trim(),
    async run({ text, target, source, fetchJson, config }) {
      const base = (config.lingvaUrl || '').trim().replace(/\/+$/, '');
      if (!base) throw fail('no_url', 'no URL configured');
      const url = `${base}/api/v1/${normaliseLang(source) || 'auto'}/${normaliseLang(target)}/${encodeURIComponent(text)}`;
      const data = await fetchJson(url);
      if (!data || typeof data.translation !== 'string' || !data.translation) {
        throw fail('empty', 'empty response');
      }
      return { text: data.translation, source: normaliseLang(source) };
    },
  },

  llm: {
    name: 'LLM API',
    kind: 'key',
    description: 'Cloud APIs: OpenAI, Anthropic, Gemini, DeepSeek, Groq, OpenCode Zen and more.',
    configKeys: ['llmApi', 'llmProtocol', 'llmUrl', 'llmModel', 'llmKey'],
    isConfigured: (config) => llmConfigured(config, 'cloud'),
    run: (args) => runLlm({ ...args, kind: 'cloud' }),
  },

  'llm-local': {
    name: 'LLM (local)',
    kind: 'selfhosted',
    description: 'Local runtimes: Ollama, LM Studio, llama.cpp, vLLM, LocalAI, Jan.',
    configKeys: ['localApi', 'localProtocol', 'localUrl', 'localModel', 'localKey'],
    isConfigured: (config) => llmConfigured(config, 'local'),
    run: (args) => runLlm({ ...args, kind: 'local' }),
  },
};

export const DEFAULT_ORDER = [
  'google',
  'google-clients5',
  'deepl',
  'mymemory',
  'mozhi',
  'libretranslate',
  'lingva',
  'llm',
  'llm-local',
];

export const DEFAULT_PROVIDERS = {
  order: [...DEFAULT_ORDER],
  enabled: Object.fromEntries(DEFAULT_ORDER.map((id) => [id, true])),
  mozhiUrl: 'https://mozhi.aryak.me',
  deeplKey: '',
  libreUrl: '',
  libreKey: '',
  lingvaUrl: '',
  llmApi: 'openai',
  llmProtocol: '',
  llmUrl: '',
  llmModel: '',
  llmKey: '',
  localApi: 'ollama',
  localProtocol: '',
  localUrl: '',
  localModel: '',
  localKey: '',
};

export function normaliseProviders(stored) {
  const value = stored && typeof stored === 'object' ? stored : {};
  const merged = { ...DEFAULT_PROVIDERS, ...value };

  const seen = new Set();
  const order = [];
  const storedOrder = Array.isArray(value.order) ? value.order : [];
  for (const id of storedOrder) {
    if (PROVIDERS[id] && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  for (const id of DEFAULT_ORDER) {
    if (!seen.has(id)) order.push(id);
  }
  merged.order = order;

  const enabled = {};
  for (const id of order) {
    enabled[id] = value.enabled && typeof value.enabled[id] === 'boolean' ? value.enabled[id] : true;
  }
  merged.enabled = enabled;

  // Unknown preset ids fall back to the first entry instead of breaking.
  if (!LLM_APIS.some((preset) => preset.id === merged.llmApi)) merged.llmApi = 'openai';
  if (!LLM_LOCAL.some((preset) => preset.id === merged.localApi)) merged.localApi = 'ollama';

  // Migrate the single OpenAI-compatible LLM of 1.2 and earlier. Local hosts
  // move to the local runtime group; remote ones become a custom cloud API.
  if (!value.llmApi && !value.localApi) {
    const legacyUrl = toBase(value.llmUrl);
    if (legacyUrl) {
      if (isLocalEndpoint(legacyUrl)) {
        merged.localApi = 'custom';
        merged.localUrl = legacyUrl;
        merged.localModel = trim(value.llmModel);
        merged.localKey = trim(value.llmKey);
        merged.llmUrl = '';
        merged.llmModel = '';
        merged.llmKey = '';
      } else {
        merged.llmApi = 'custom';
        merged.llmUrl = legacyUrl;
      }
    }
  }

  return merged;
}

export function isConfigured(id, config) {
  const provider = PROVIDERS[id];
  if (!provider) return false;
  if (provider.isConfigured) return provider.isConfigured(config);
  return true;
}

/** Enabled + configured providers, in the user's order. */
export function providerChain(config) {
  return config.order.filter(
    (id) => config.enabled[id] !== false && isConfigured(id, config)
  );
}
