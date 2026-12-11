/*
 * Translation providers for TwoStrangers Auto-Translate.
 *
 * Each provider is a small adapter with a single job: take text and return
 * { text, source }. The service worker tries them in the user's order.
 *
 *   Public (no key) : Google (two mirrors), MyMemory, Mozhi
 *   Keyed           : DeepL
 *   Self-hosted     : LibreTranslate, Lingva, any OpenAI-compatible LLM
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
    name: 'LLM (OpenAI-compatible)',
    kind: 'selfhosted',
    description: 'Any chat completions endpoint: Ollama, LM Studio, OpenRouter, OpenAI…',
    configKeys: ['llmUrl', 'llmModel', 'llmKey'],
    isConfigured: (config) => !!(config.llmUrl || '').trim() && !!(config.llmModel || '').trim(),
    async run({ text, target, fetchJson, config }) {
      const url = (config.llmUrl || '').trim();
      const model = (config.llmModel || '').trim();
      if (!url || !model) throw fail('no_config', 'no URL or model configured');

      const language = LANGUAGE_NAMES[target] || target;
      const headers = { 'Content-Type': 'application/json' };
      if ((config.llmKey || '').trim()) headers.Authorization = `Bearer ${config.llmKey.trim()}`;

      const data = await fetchJson(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content:
                'You are a translation engine for a live chat. Translate the user message into ' +
                `${language}. Reply with the translation only: no quotes, no notes, no explanations. ` +
                'Keep emojis, slang and tone. If the text is already in that language, repeat it unchanged.',
            },
            { role: 'user', content: text },
          ],
        }),
      });

      const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
      let translated = choice && choice.message && choice.message.content;
      if (typeof translated !== 'string' || !translated.trim()) throw fail('empty', 'empty response');
      translated = translated.trim().replace(/^["'“”](.*)["'“”]$/s, '$1').trim();
      return { text: translated, source: 'auto' };
    },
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
];

export const DEFAULT_PROVIDERS = {
  order: [...DEFAULT_ORDER],
  enabled: Object.fromEntries(DEFAULT_ORDER.map((id) => [id, true])),
  mozhiUrl: 'https://mozhi.aryak.me',
  deeplKey: '',
  libreUrl: '',
  libreKey: '',
  lingvaUrl: '',
  llmUrl: '',
  llmModel: '',
  llmKey: '',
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
