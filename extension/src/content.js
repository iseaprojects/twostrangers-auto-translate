/*
 * TwoStrangers Auto-Translate — isolated-world content script.
 *
 * Watches the chat message list, translates incoming bubbles in place, keeps
 * the original available, and renders the on-page control panel.
 */
(() => {
  'use strict';

  if (window.__tsxContentLoaded) return;
  window.__tsxContentLoaded = true;

  const t = (key, substitutions, fallback) =>
    globalThis.tsxI18n ? globalThis.tsxI18n.t(key, substitutions, fallback) : fallback ?? key;

  /* ----------------------------------------------------------- settings -- */

  const DEFAULTS = {
    enabled: true,
    translateIncoming: true,
    translateOutgoing: false,
    showOriginal: false,
    showSent: true,
    autoPeerLang: true,
    targetLang: 'es',
    peerLang: 'en',
    engine: 'google', // 'google' | 'builtin'
  };

  const LANGS = [
    ['es', 'Español'],
    ['en', 'English'],
    ['pt', 'Português'],
    ['fr', 'Français'],
    ['de', 'Deutsch'],
    ['it', 'Italiano'],
    ['ru', 'Русский'],
    ['uk', 'Українська'],
    ['pl', 'Polski'],
    ['nl', 'Nederlands'],
    ['tr', 'Türkçe'],
    ['ar', 'العربية'],
    ['hi', 'हिन्दी'],
    ['id', 'Indonesia'],
    ['vi', 'Tiếng Việt'],
    ['th', 'ไทย'],
    ['ja', '日本語'],
    ['ko', '한국어'],
    ['zh-CN', '中文'],
    ['he', 'עברית'],
    ['el', 'Ελληνικά'],
    ['ro', 'Română'],
    ['sv', 'Svenska'],
    ['cs', 'Čeština'],
    ['fil', 'Filipino'],
  ];

  let settings = { ...DEFAULTS };
  let settingsToken = 0;

  /* -------------------------------------------------------------- state -- */

  let host = null;
  let shadow = null;
  let panel = null;
  let container = null;
  let containerObserver = null;
  let bodyObserver = null;
  let scanTimer = 0;
  let counters = { translated: 0, failed: 0 };
  let lastError = '';
  let builtinReady = 'unknown'; // unknown | preparing | ready | failed
  let builtinProgress = -1; // 0..1 while the language pack downloads

  const pending = []; // { el, text, token }
  let running = 0;
  const MAX_CONCURRENT = 3;
  const memo = new Map();
  const MEMO_LIMIT = 400;

  const langHistory = []; // recently detected peer languages
  let lastAutoSwitch = 0;
  let lastMessageCount = 0;
  let toastTimer = 0;

  const pageRequests = new Map();
  let pageSeq = 0;

  /* ------------------------------------------------------------ helpers -- */

  const isChatMessage = (el) =>
    el instanceof HTMLElement && el.classList.contains('msg');

  const PAGE_REQUEST_TIMEOUT = 25000;

  const PAGE_ERRORS = {
    builtin_unavailable: 'errBuiltinUnavailable',
    builtin_no_pack: 'errBuiltinNoPack',
    detector_unavailable: 'errBuiltinDetector',
  };

  function pageError(data) {
    const key = PAGE_ERRORS[data && data.code];
    if (key) return new Error(t(key, Array.isArray(data.params) ? data.params : []));
    return new Error((data && data.error) || t('errLocalEngine'));
  }

  const PROVIDER_LABELS = {
    google: 'Google',
    'google-clients5': 'Google (clients5)',
    mymemory: 'MyMemory',
    mozhi: 'Mozhi',
    deepl: 'DeepL',
    libretranslate: 'LibreTranslate',
    lingva: 'Lingva',
    llm: 'LLM',
    'llm-local': 'LLM (local)',
    'chrome-local': 'Chrome local',
  };

  function letterRatio(text) {
    const compact = text.replace(/\s+/g, '');
    if (!compact) return 0;
    const letters = compact.match(/[\p{L}\p{N}]/gu);
    return letters ? letters.length / compact.length : 0;
  }

  function looksTranslatable(text) {
    if (!text || !text.trim()) return false;
    // Emoji-only, "12345", "!!!" — nothing to translate.
    if (letterRatio(text) < 0.15) return false;
    if (/^https?:\/\/\S+$/i.test(text.trim())) return false;
    return true;
  }

  function baseLang(tag) {
    return String(tag || '')
      .split('-')[0]
      .toLowerCase();
  }

  function languageName(code) {
    const base = baseLang(code);
    const found = LANGS.find(([value]) => baseLang(value) === base);
    return found ? found[1] : code.toUpperCase();
  }

  /*
   * The peer's language is guessed from the language detector of the engine:
   * once 70% of the last messages come from one language, "El otro habla" is
   * switched to it and the translation of outgoing messages follows.
   */
  function noteDetectedLanguage(source) {
    const lang = baseLang(source);
    if (!settings.autoPeerLang || !lang || lang === 'und' || lang.length > 3) return;

    langHistory.push(lang);
    if (langHistory.length > 8) langHistory.shift();
    if (langHistory.length < 3) return;

    const counts = new Map();
    for (const item of langHistory) counts.set(item, (counts.get(item) || 0) + 1);
    let best = null;
    let bestCount = 0;
    for (const [code, count] of counts) {
      if (count > bestCount) {
        best = code;
        bestCount = count;
      }
    }
    if (!best || bestCount / langHistory.length < 0.7) return;
    if (best === baseLang(settings.peerLang)) return;
    if (Date.now() - lastAutoSwitch < 15000) return;

    lastAutoSwitch = Date.now();
    langHistory.length = 0;
    settings = { ...settings, peerLang: best };
    try {
      chrome.storage.sync.set({ peerLang: best });
    } catch {
      /* extension reloaded */
    }
    pushConfig();
    syncPanel();
    showToast(t('toastDetected', [languageName(best)]));
  }

  function showToast(text) {
    if (!shadow) return;
    const toast = shadow.querySelector('[data-role=toast]');
    if (!toast) return;
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 4500);
  }

  /* ------------------------------------------------------ bubble status -- */

  function setBubbleStatus(el, kind) {
    let node = el.querySelector(':scope > .tsx-status');
    el.classList.toggle('tsx-pending', kind === 'pending');
    el.classList.toggle('tsx-failed', kind === 'failed');

    if (kind === 'clear') {
      if (node) node.remove();
      return;
    }

    if (kind === 'pending') {
      if (!node) {
        node = document.createElement('span');
        node.className = 'tsx-status';
        node.innerHTML = '<i></i><i></i><i></i>';
        node.title = t('translating');
        el.appendChild(node);
      }
      return;
    }

    // failed
    if (!node) {
      node = document.createElement('span');
      node.className = 'tsx-status';
      el.appendChild(node);
    }
    node.textContent = '';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tsx-retry';
    button.textContent = t('retry');
    if (lastError) button.title = lastError;
    node.appendChild(button);
  }

  /* --------------------------------------------------------- page bridge -- */

  function postToPage(payload) {
    try {
      window.postMessage({ __tsx: 1, dir: 'to-page', ...payload }, '*');
    } catch {
      /* ignore */
    }
  }

  function pushConfig() {
    postToPage({
      type: 'config',
      config: {
        enabled: settings.enabled,
        translateOutgoing: settings.translateOutgoing,
        peerLang: settings.peerLang,
      },
    });
  }

  function pageBuiltinTranslate(text, target, source = 'auto') {
    return new Promise((resolve, reject) => {
      const id = ++pageSeq;
      const timer = setTimeout(() => {
        pageRequests.delete(id);
        reject(new Error(t('errLocalTimeout')));
      }, PAGE_REQUEST_TIMEOUT);

      pageRequests.set(id, {
        resolve: (payload) => {
          clearTimeout(timer);
          resolve(payload);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });

      postToPage({ type: 'builtin-translate', id, text, target, source });
    });
  }

  /* ---------------------------------------------------------- translate -- */

  function bgTranslate(text, target, source) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn) => (value) => {
        if (settled) return;
        settled = true;
        fn(value);
      };
      try {
        chrome.runtime.sendMessage(
          { type: 'translate', text, target, source, engine: 'google' },
          (response) => {
            if (chrome.runtime.lastError) {
              return done(reject)(new Error(chrome.runtime.lastError.message));
            }
            if (!response) return done(reject)(new Error(t('errNoResponse')));
            if (!response.ok) return done(reject)(new Error(response.error || t('errTranslate')));
            done(resolve)({
              text: response.text,
              source: response.source,
              same: !!response.same,
              provider: response.provider || 'google',
            });
          }
        );
      } catch (error) {
        done(reject)(error);
      }
    });
  }

  async function translate(text, target, source = 'auto') {
    const engine = settings.engine;
    const key = `${engine}|${target}|${source}|${text}`;
    const hit = memo.get(key);
    if (hit) return hit;

    const task = (async () => {
      if (engine === 'builtin') {
        try {
          const result = await pageBuiltinTranslate(text, target, source);
          return { ...result, provider: result.provider || 'chrome-local' };
        } catch (error) {
          lastError = (error && error.message) || String(error);
          return bgTranslate(text, target, source);
        }
      }
      try {
        return await bgTranslate(text, target, source);
      } catch (error) {
        try {
          return await pageBuiltinTranslate(text, target, source);
        } catch {
          throw error;
        }
      }
    })();

    if (memo.size >= MEMO_LIMIT) memo.clear();
    memo.set(key, task);
    task.catch(() => memo.delete(key));
    return task;
  }

  /* ------------------------------------------------------------- render -- */

  function renderTranslation(el, original, translated) {
    if (el.dataset.tsxState === 'done') return;

    setBubbleStatus(el, 'clear');

    const originalWrap = document.createElement('span');
    originalWrap.className = 'tsx-orig';
    const translatedWrap = document.createElement('span');
    translatedWrap.className = 'tsx-tr';
    translatedWrap.textContent = translated;

    // Move the existing text node(s) into the wrapper instead of destroying
    // them: Svelte keeps a reference to that node and still owns it.
    const fragment = document.createDocumentFragment();
    while (el.firstChild) fragment.appendChild(el.firstChild);
    originalWrap.appendChild(fragment);

    el.append(originalWrap, translatedWrap);
    el.dataset.tsxState = 'done';
    el.dataset.tsxOrig = original;
    el.classList.add('tsx-translated');
    el.title = original;
  }

  function restore(el) {
    const wrap = el.querySelector(':scope > .tsx-orig');
    if (wrap) {
      const fragment = document.createDocumentFragment();
      while (wrap.firstChild) fragment.appendChild(wrap.firstChild);
      el.replaceChildren(fragment);
    }
    const translatedWrap = el.querySelector(':scope > .tsx-tr');
    if (translatedWrap) translatedWrap.remove();

    setBubbleStatus(el, 'clear');
    delete el.dataset.tsxState;
    delete el.dataset.tsxOrig;
    delete el.dataset.tsxTries;
    delete el.dataset.tsxSrc;
    el.classList.remove('tsx-translated');
    el.removeAttribute('title');
  }

  /* --------------------------------------------------------------- scan -- */

  function messageKind(el) {
    if (el.classList.contains('msg--me')) return 'me';
    if (el.classList.contains('msg--them')) return 'them';
    if (el.classList.contains('msg--end')) return 'end';
    return 'other';
  }

  function shouldHandle(el) {
    if (!settings.enabled || !settings.translateIncoming) return false;
    if (messageKind(el) !== 'them') return false;
    if (el.dataset.tsxState) return false;
    if (el.closest('[data-tsx-host]')) return false;
    return true;
  }

  function scan() {
    if (!container || !container.isConnected) return;

    // A new stranger means a new language history.
    const bubbles = container.querySelectorAll('.msg').length;
    if (bubbles < lastMessageCount || (langHistory.length && container.querySelector('.msg--end'))) {
      langHistory.length = 0;
    }
    lastMessageCount = bubbles;

    for (const el of container.children) {
      if (!isChatMessage(el) || !shouldHandle(el)) continue;
      const text = (el.textContent || '').trim();
      if (!looksTranslatable(text)) {
        el.dataset.tsxState = 'ignored';
        continue;
      }
      el.dataset.tsxState = 'queued';
      el.dataset.tsxSrc = text;
      setBubbleStatus(el, 'pending');
      pending.push({ el, text, token: settingsToken });
    }
    pump();
    updateStatus();
  }

  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      scan();
    }, 60);
  }

  function pump() {
    while (running < MAX_CONCURRENT && pending.length) {
      const job = pending.shift();
      running += 1;
      runJob(job).finally(() => {
        running -= 1;
        pump();
      });
    }
  }

  async function runJob(job) {
    const { el, text, token } = job;
    const target = settings.targetLang;
    if (!el.isConnected || token !== settingsToken) return;
    if (el.dataset.tsxState !== 'queued') return;

    try {
      const result = await translate(text, target, 'auto');
      if (!el.isConnected || token !== settingsToken) return;
      if (el.dataset.tsxState !== 'queued') return;
      if (!result || typeof result.text !== 'string') throw new Error(t('errEmptyResponse'));

      if (result.source) noteDetectedLanguage(result.source);

      const equivalent =
        result.same ||
        result.text.trim().toLowerCase() === text.trim().toLowerCase() ||
        (result.source && result.source.toLowerCase() === target.toLowerCase());

      if (equivalent) {
        el.dataset.tsxState = 'same';
        setBubbleStatus(el, 'clear');
        return;
      }

      renderTranslation(el, text, result.text);
      setBubbleStatus(el, 'clear');
      if (result.provider) {
        const provider = PROVIDER_LABELS[result.provider] || result.provider;
        el.title = `${text}\n\n${t('tooltipProvider', [provider])}`;
      }
      counters.translated += 1;
      lastError = '';
    } catch (error) {
      const tries = Number(el.dataset.tsxTries || '0') + 1;
      el.dataset.tsxTries = String(tries);
      lastError = (error && error.message) || String(error);
      if (tries <= 2) {
        el.dataset.tsxState = 'queued';
        setBubbleStatus(el, 'pending');
        setTimeout(() => {
          if (el.isConnected && el.dataset.tsxState === 'queued' && token === settingsToken) {
            pending.push({
              el,
              text: el.dataset.tsxSrc || text,
              token,
            });
            pump();
          }
        }, 1200 * tries);
      } else {
        el.dataset.tsxState = 'error';
        setBubbleStatus(el, 'failed');
        counters.failed += 1;
      }
    } finally {
      updateStatus();
    }
  }

  function retryTranslation(el) {
    if (!el.dataset.tsxSrc) return;
    el.dataset.tsxTries = '0';
    el.dataset.tsxState = 'queued';
    setBubbleStatus(el, 'pending');
    pending.push({ el, text: el.dataset.tsxSrc, token: settingsToken });
    pump();
  }

  /*
   * Re-queues every bubble that exhausted the provider chain. Used by the panel
   * button and automatically when the browser comes back online.
   */
  function retryFailed() {
    if (!container) return 0;
    const failed = [...container.querySelectorAll('.msg[data-tsx-state="error"]')];
    for (const [index, el] of failed.entries()) {
      setTimeout(() => {
        if (el.isConnected && el.dataset.tsxState === 'error') retryTranslation(el);
      }, index * 300);
    }
    const button = shadow && shadow.querySelector('[data-action=retry-all]');
    if (button) button.hidden = true;
    setTimeout(updateStatus, 60);
    return failed.length;
  }

  function resetAll() {
    pending.length = 0;
    settingsToken += 1;
    memo.clear();
    counters = { translated: 0, failed: 0 };
    lastError = '';
    langHistory.length = 0;
    if (!container) return;
    for (const el of container.querySelectorAll('.msg')) {
      if (el.dataset.tsxState === 'done') restore(el);
      else setBubbleStatus(el, 'clear');
      delete el.dataset.tsxState;
      delete el.dataset.tsxTries;
    }
    scan();
  }

  function clearSentAnnotations() {
    if (!container) return;
    for (const node of container.querySelectorAll('.msg > .tsx-sent')) node.remove();
    for (const el of container.querySelectorAll('.msg--me[data-tsx-sent]')) {
      delete el.dataset.tsxSent;
    }
  }

  /* ------------------------------------------------------------- attach -- */

  let delegatedContainer = null;

  function onContainerClick(event) {
    const target = event.target instanceof Element ? event.target.closest('.tsx-retry') : null;
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    const bubble = target.closest('.msg');
    if (bubble) retryTranslation(bubble);
  }

  function attach(next) {
    if (container === next) return;
    container = next;
    if (containerObserver) containerObserver.disconnect();
    if (!container) return;
    containerObserver = new MutationObserver(() => {
      scheduleScan();
    });
    containerObserver.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    if (delegatedContainer !== container) {
      if (delegatedContainer) delegatedContainer.removeEventListener('click', onContainerClick, true);
      container.addEventListener('click', onContainerClick, true);
      delegatedContainer = container;
    }
    scheduleScan();
  }

  function checkPage() {
    const chatPage = document.querySelector('.chat-page');
    if (host) host.toggleAttribute('data-visible', !!chatPage);

    const list = document.querySelector('.chat .messages, .messages');
    if (list && list !== container) attach(list);
    if (!list && container) attach(null);
  }

  function observeBody() {
    if (bodyObserver) bodyObserver.disconnect();
    bodyObserver = new MutationObserver(() => {
      if (document.querySelector('.chat-page')) checkPage();
    });
    bodyObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  /* ---------------------------------------------------------------- panel -- */

  const PANEL_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Satoshi", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; }
    .wrap { position: fixed; right: 14px; bottom: 74px; z-index: 2147483000; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; pointer-events: none; }
    .wrap[hidden] { display: none; }
    .fab {
      pointer-events: auto; width: 44px; height: 44px; border-radius: 12px; border: 1.5px solid #3b2b21;
      background: #f6c445; color: #3b2b21; font: 700 12px/1 "Satoshi", system-ui, sans-serif;
      letter-spacing: .02em; cursor: pointer; display: grid; place-items: center; position: relative;
      box-shadow: 2px 2px 0 #3b2b21; transition: transform .12s ease, box-shadow .12s ease;
    }
    .fab:hover { transform: translate(1px, 1px); box-shadow: 1px 1px 0 #3b2b21; }
    .fab:active { transform: translate(2px, 2px); box-shadow: 0 0 0 #3b2b21; }
    .fab .dot { position: absolute; top: -4px; right: -4px; width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid #3b2b21; background: #6ac36a; }
    .fab[data-off] { background: #e8dcc4; color: #7b6a5b; }
    .fab[data-off] .dot { background: #c9b89d; }
    .fab[data-error] .dot { background: #d4483b; }

    .panel {
      pointer-events: auto; width: 256px; max-height: calc(100dvh - 150px); overflow-y: auto;
      padding: 12px 12px 10px; border: 1.5px solid #3b2b21; border-radius: 14px;
      background: #fdf6e6; color: #3b2b21; box-shadow: 3px 3px 0 rgba(59,43,33,.9); font-size: 12.5px; line-height: 1.35;
      overscroll-behavior: contain;
    }
    .panel[hidden] { display: none; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
    .title { font-size: 13px; font-weight: 700; letter-spacing: -.01em; }
    .close { border: 0; background: transparent; color: #7b6a5b; font-size: 16px; line-height: 1; cursor: pointer; padding: 2px 4px; border-radius: 6px; }
    .close:hover { background: #efe4cd; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 4px 0; }
    .row > span { color: #3b2b21; font-weight: 550; }
    .row.sub > span { color: #7b6a5b; font-weight: 500; padding-left: 8px; }
    select {
      appearance: none; max-width: 118px; padding: 5px 22px 5px 8px; border: 1.5px solid #3b2b21; border-radius: 8px;
      background: #fffdf7 url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='6'><path d='M1 1l4 4 4-4' fill='none' stroke='%233b2b21' stroke-width='1.6'/></svg>") no-repeat right 7px center;
      color: #3b2b21; font: 600 12px/1.2 inherit; cursor: pointer;
    }
    select:focus-visible { outline: 2px solid #f6c445; outline-offset: 1px; }
    input[type=checkbox] {
      appearance: none; width: 34px; height: 20px; border: 1.5px solid #3b2b21; border-radius: 999px;
      background: #efe4cd; position: relative; cursor: pointer; transition: background .15s ease; flex: 0 0 auto;
    }
    input[type=checkbox]::after { content: ""; position: absolute; top: 1px; left: 1px; width: 14px; height: 14px; border-radius: 50%; background: #fffdf7; border: 1px solid #3b2b21; transition: transform .15s ease; }
    input[type=checkbox]:checked { background: #6ac36a; }
    input[type=checkbox]:checked::after { transform: translateX(14px); }
    .sep { height: 1px; background: #e8dcc4; margin: 8px 0 6px; }
    .status { display: flex; align-items: center; gap: 6px; margin-top: 8px; color: #7b6a5b; font-size: 11px; min-height: 14px; }
    .status .b { width: 6px; height: 6px; border-radius: 50%; background: #6ac36a; flex: 0 0 auto; }
    .status[data-kind=error] { color: #a8342a; }
    .status[data-kind=error] .b { background: #d4483b; }
    .toast { pointer-events: none; max-width: 256px; padding: 8px 11px; border: 1.5px solid #3b2b21; border-radius: 10px; background: #fffdf7; color: #3b2b21; font-size: 11.5px; line-height: 1.35; box-shadow: 2px 2px 0 rgba(59,43,33,.85); }
    .toast[hidden] { display: none; }
    .hint { margin: 6px 0 0; color: #a3927f; font-size: 10.5px; line-height: 1.35; }
    .btn { width: 100%; margin-top: 8px; padding: 7px 10px; border: 1.5px solid #3b2b21; border-radius: 9px; background: #f6c445; color: #3b2b21; font: 700 11.5px/1.2 inherit; cursor: pointer; box-shadow: 2px 2px 0 #3b2b21; }
    .btn:hover { transform: translate(1px, 1px); box-shadow: 1px 1px 0 #3b2b21; }
    .btn[hidden] { display: none; }
    .btn--ghost { background: #fffdf7; font-weight: 600; color: #7b6a5b; box-shadow: none; }
    .btn--ghost:hover { transform: none; box-shadow: none; background: #efe4cd; color: #3b2b21; }
    .actions { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
    .keys { margin: 8px 0 0; color: #a3927f; font-size: 10px; line-height: 1.5; }
    kbd { padding: 0 3px; border: 1px solid #d9caae; border-radius: 4px; background: #fffdf7; font: 600 9.5px/1.4 "Satoshi", system-ui, sans-serif; }
  `;

  function languageOptions(selected) {
    return LANGS.map(
      ([code, name]) =>
        `<option value="${code}"${code === selected ? ' selected' : ''}>${name}</option>`
    ).join('');
  }

  function buildPanel() {
    host = document.createElement('div');
    host.id = 'tsx-auto-translate';
    host.setAttribute('data-tsx-host', '');
    host.hidden = false;
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>${PANEL_CSS}</style>
      <div class="wrap" hidden>
        <div class="toast" data-role="toast" hidden></div>
        <div class="panel" hidden>
          <div class="head">
            <span class="title" data-i18n="panelTitle"></span>
            <button class="close" type="button" data-i18n-title="panelClose">×</button>
          </div>
          <div class="row"><span data-i18n="panelActive"></span><input type="checkbox" data-k="enabled"></div>
          <div class="row"><span data-i18n="panelMyLanguage"></span><select data-k="targetLang">${languageOptions(settings.targetLang)}</select></div>
          <div class="row sub"><span data-i18n="panelIncoming"></span><input type="checkbox" data-k="translateIncoming"></div>
          <div class="sep"></div>
          <div class="row sub"><span data-i18n="panelOutgoing"></span><input type="checkbox" data-k="translateOutgoing"></div>
          <div class="row"><span data-i18n="panelPeer"></span><select data-k="peerLang">${languageOptions(settings.peerLang)}</select></div>
          <div class="row sub"><span data-i18n="panelDetect"></span><input type="checkbox" data-k="autoPeerLang"></div>
          <div class="row sub"><span data-i18n="panelShowSent"></span><input type="checkbox" data-k="showSent"></div>
          <div class="sep"></div>
          <div class="row"><span data-i18n="panelEngine"></span><select data-k="engine">
            <option value="google">Google</option>
            <option value="builtin" data-i18n="engineLocal"></option>
          </select></div>
          <div class="row sub"><span data-i18n="panelShowOriginal"></span><input type="checkbox" data-k="showOriginal"></div>
          <button class="btn" type="button" data-action="prepare" hidden data-i18n="panelPrepare"></button>
          <div class="status" data-role="status"><span class="b"></span><span data-role="statusText" data-i18n="statusReady"></span></div>
          <p class="hint" data-role="hint"></p>
          <div class="actions">
            <button class="btn btn--ghost" type="button" data-action="export" data-i18n="panelSave"></button>
            <button class="btn btn--ghost" type="button" data-action="retry-all" hidden data-i18n="panelRetryAll"></button>
          </div>
          <p class="keys" data-i18n="panelKeys"></p>
        </div>
        <button class="fab" type="button" data-i18n-title="fabTitle"><span data-role="fabLabel">ES</span><span class="dot"></span></button>
      </div>
    `;

    if (globalThis.tsxI18n) globalThis.tsxI18n.apply(shadow);

    panel = shadow.querySelector('.panel');
    const wrap = shadow.querySelector('.wrap');
    wrap.hidden = false;

    shadow.querySelector('.fab').addEventListener('click', () => {
      panel.hidden = !panel.hidden;
    });
    shadow.querySelector('.close').addEventListener('click', () => {
      panel.hidden = true;
    });

    for (const input of shadow.querySelectorAll('input[data-k]')) {
      input.addEventListener('change', () => {
        updateSetting(input.dataset.k, input.checked);
      });
    }
    for (const select of shadow.querySelectorAll('select[data-k]')) {
      select.addEventListener('change', () => {
        updateSetting(select.dataset.k, select.value);
      });
    }
    shadow.querySelector('[data-action=prepare]').addEventListener('click', prepareBuiltin);
    shadow.querySelector('[data-action=retry-all]').addEventListener('click', () => {
      const count = retryFailed();
      if (count) {
        showToast(t(count === 1 ? 'toastRetryOne' : 'toastRetryMany', [String(count)]));
      }
    });
    shadow.querySelector('[data-action=export]').addEventListener('click', saveTranscript);

    document.addEventListener(
      'pointerdown',
      (event) => {
        if (panel.hidden) return;
        if (event.composedPath && event.composedPath().includes(host)) return;
        panel.hidden = true;
      },
      true
    );

    // The chat view binds Escape to "skip this stranger"; when the panel is open
    // Escape should only close the panel.
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || panel.hidden) return;
        event.preventDefault();
        event.stopPropagation();
        panel.hidden = true;
      },
      true
    );

    document.body.appendChild(host);
    syncPanel();
  }

  function updateSetting(key, value) {
    settings = { ...settings, [key]: value };
    try {
      chrome.storage.sync.set({ [key]: value });
    } catch {
      /* extension reloaded */
    }
    afterSettingsChange(key);
  }

  function syncPanel() {
    if (!shadow) return;
    for (const input of shadow.querySelectorAll('input[data-k]')) {
      input.checked = !!settings[input.dataset.k];
    }
    for (const select of shadow.querySelectorAll('select[data-k]')) {
      if (select.dataset.k === 'peerLang' || select.dataset.k === 'targetLang') {
        const options = new Set([...select.options].map((o) => o.value));
        if (!options.has(settings[select.dataset.k])) {
          select.insertAdjacentHTML(
            'beforeend',
            `<option value="${settings[select.dataset.k]}">${settings[select.dataset.k]}</option>`
          );
        }
      }
      select.value = settings[select.dataset.k];
    }
    const fab = shadow.querySelector('.fab');
    fab.toggleAttribute('data-off', !settings.enabled);
    shadow.querySelector('[data-role=fabLabel]').textContent = settings.targetLang
      .replace(/-.*/, '')
      .toUpperCase();
    const prepare = shadow.querySelector('[data-action=prepare]');
    prepare.hidden = settings.engine !== 'builtin' || builtinReady === 'ready';
    updateStatus();
  }

  function updateStatus() {
    if (!shadow) return;
    const wrap = shadow.querySelector('[data-role=status]');
    const text = shadow.querySelector('[data-role=statusText]');
    const hint = shadow.querySelector('[data-role=hint]');
    const fab = shadow.querySelector('.fab');

    let kind = 'ok';
    let label = '';

    if (!settings.enabled) {
      label = t('statusOff');
    } else if (!settings.translateIncoming) {
      label = t('statusOutgoingOnly');
    } else if (lastError) {
      kind = 'error';
      label = lastError.length > 58 ? `${lastError.slice(0, 55)}…` : lastError;
    } else {
      const engineName = settings.engine === 'builtin' ? t('engineLocal') : 'Google';
      label = t('statusLine', [
        engineName,
        settings.targetLang.toUpperCase(),
        String(counters.translated),
      ]);
    }

    if (settings.engine === 'builtin') {
      hint.textContent = builtinReady === 'ready' ? t('hintLocalReady') : t('hintLocalFirst');
      if (settings.enabled && builtinReady === 'preparing') {
        kind = 'ok';
        label =
          builtinProgress > 0 && builtinProgress < 1
            ? t('statusDownloading', [String(Math.round(builtinProgress * 100))])
            : t('statusPreparing');
      } else if (builtinReady === 'failed') {
        kind = 'error';
        label = t('statusLocalFailed');
      }
    } else if (settings.autoPeerLang) {
      hint.textContent =
        t('hintDetected', [languageName(settings.peerLang)]) +
        (settings.translateOutgoing ? ' ' + t('hintDetectedOutgoing') : '');
    } else {
      hint.textContent = settings.translateOutgoing ? t('hintOutgoing') : t('hintIncomingOnly');
    }

    wrap.dataset.kind = kind;
    text.textContent = label;
    fab.toggleAttribute('data-error', kind === 'error');

    const prepare = shadow.querySelector('[data-action=prepare]');
    if (prepare) {
      prepare.textContent =
        builtinReady === 'preparing' && builtinProgress > 0 && builtinProgress < 1
          ? t('panelDownloading', [String(Math.round(builtinProgress * 100))])
          : t('panelPrepare');
    }

    const retryAll = shadow.querySelector('[data-action=retry-all]');
    if (retryAll) {
      retryAll.hidden = !container || !container.querySelector('.msg[data-tsx-state="error"]');
    }
  }

  async function prepareBuiltin() {
    builtinReady = 'preparing';
    builtinProgress = -1;
    updateStatus();
    const id = ++pageSeq;
    const done = new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, error: t('errPrepareTimeout') }), 90000);
      pageRequests.set(id, {
        resolve: (payload) => {
          clearTimeout(timer);
          resolve(payload);
        },
        reject: (error) => {
          clearTimeout(timer);
          resolve({ ok: false, error: (error && error.message) || String(error) });
        },
      });
    });
    postToPage({
      type: 'prepare-builtin',
      id,
      source: settings.peerLang,
      target: settings.targetLang,
    });
    const result = await done;
    builtinReady = result && result.ok ? 'ready' : 'failed';
    if (builtinReady === 'ready') builtinProgress = 1;
    if (!result.ok) {
      lastError = result.code || result.error ? pageError(result).message : t('errPrepareFailed');
    }
    syncPanel();
  }

  /* -------------------------------------------------------------- events -- */

  function afterSettingsChange(changed) {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('tsx-show-orig', !!settings.showOriginal);
    }
    if (!settings.showSent || !settings.enabled) clearSentAnnotations();
    pushConfig();
    syncPanel();

    if (changed === 'enabled' || changed === 'translateIncoming' || changed === 'targetLang') {
      resetAll();
      if (changed === 'targetLang') builtinReady = 'unknown';
    } else if (changed === 'engine') {
      memo.clear();
      resetAll();
    }
  }

  function onPageMessage(event) {
    const data = event.data;
    if (!data || data.__tsx !== 1 || data.dir !== 'to-content') return;

    switch (data.type) {
      case 'hello':
        pushConfig();
        break;

      case 'builtin-result': {
        const request = pageRequests.get(data.id);
        if (!request) break;
        pageRequests.delete(data.id);
        if (data.ok) request.resolve({ text: data.text, source: data.source, same: !!data.same });
        else request.reject(pageError(data));
        break;
      }

      case 'prepare-result': {
        const request = pageRequests.get(data.id);
        if (!request) break;
        pageRequests.delete(data.id);
        request.resolve(data);
        break;
      }

      case 'builtin-progress': {
        const loaded = Number(data.loaded);
        builtinProgress = Number.isFinite(loaded) ? Math.min(1, Math.max(0, loaded)) : -1;
        updateStatus();
        break;
      }

      case 'outgoing-request': {
        handleOutgoing(data);
        break;
      }

      default:
        break;
    }
  }

  async function handleOutgoing({ id, text }) {
    const original = typeof text === 'string' ? text : '';
    let out = original;
    try {
      if (
        settings.enabled &&
        settings.translateOutgoing &&
        looksTranslatable(original) &&
        settings.peerLang
      ) {
        const result = await translate(original, settings.peerLang, 'auto');
        if (result && typeof result.text === 'string' && result.text.trim()) {
          const same = result.source && result.source.toLowerCase() === settings.peerLang.toLowerCase();
          out = same ? original : result.text;
        }
      }
    } catch (error) {
      lastError = (error && error.message) || String(error);
      updateStatus();
    }
    if (out !== original) annotateSent(original, out);
    postToPage({ type: 'outgoing-result', id, text: out });
  }

  /*
   * Marks the sent bubble with the exact text the other person receives. The
   * hook and the bubble are matched by content: the newest unannotated "me"
   * bubble with the same original text.
   */
  function annotateSent(original, sent) {
    if (!settings.showSent || !container) return;
    const bubbles = container.querySelectorAll('.msg--me:not([data-tsx-sent])');
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const el = bubbles[i];
      if ((el.textContent || '').trim() !== original.trim()) continue;
      const note = document.createElement('span');
      note.className = 'tsx-sent';
      note.textContent = `→ ${sent}`;
      note.title = t('transcriptSent');
      el.appendChild(note);
      el.dataset.tsxSent = '1';
      return;
    }
  }

  /* ------------------------------------------------------------ transcript -- */

  function transcriptText() {
    const now = new Date();
    const locale = (globalThis.tsxI18n && globalThis.tsxI18n.locale) || 'en';
    const date = now.toLocaleDateString(locale, {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
    const time = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

    const lines = [
      `# ${t('transcriptTitle')}`,
      '',
      t('transcriptSaved', [date, time, languageName(settings.targetLang)]),
      '',
    ];
    if (!container) return lines.concat(`_${t('transcriptEmpty')}_`, '').join('\n');

    let count = 0;
    for (const el of container.querySelectorAll('.msg')) {
      if (el.classList.contains('msg--end')) {
        lines.push('---', '');
        continue;
      }
      const mine = el.classList.contains('msg--me');
      const original = el.querySelector(':scope > .tsx-orig');
      const source = (el.dataset.tsxOrig || el.dataset.tsxSrc || '').trim()
        || (original ? original.textContent : el.textContent).trim();
      if (!source) continue;

      count += 1;
      lines.push(`**${mine ? t('transcriptMe') : t('transcriptThem')}:** ${source}`);

      const translated = el.querySelector(':scope > .tsx-tr');
      const target = translated ? translated.textContent.trim() : '';
      if (target && target !== source) lines.push(`> _${t('transcriptTranslation')}:_ ${target}`);

      const sent = el.querySelector(':scope > .tsx-sent');
      if (mine && sent) {
        const outgoing = sent.textContent.replace(/^→\s*/, '').trim();
        if (outgoing && outgoing !== source) {
          lines.push(`> _${t('transcriptSent')}:_ ${outgoing}`);
        }
      }
      lines.push('');
    }

    if (!count) lines.push(`_${t('transcriptEmpty')}_`, '');
    return lines.join('\n');
  }

  function saveTranscript() {
    try {
      const blob = new Blob([transcriptText()], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const pad = (value) => String(value).padStart(2, '0');
      const stamp = new Date();
      const name =
        'twostrangers-' +
        `${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}` +
        `-${pad(stamp.getHours())}${pad(stamp.getMinutes())}` +
        '.md';

      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        link.remove();
        URL.revokeObjectURL(url);
      }, 1000);
      showToast(t('toastSaved'));
    } catch (error) {
      lastError = (error && error.message) || String(error);
      updateStatus();
    }
  }

  /* ---------------------------------------------------------------- boot -- */

  // First install: follow the browser UI language instead of assuming Spanish.
  function preferredTarget() {
    try {
      const ui = (chrome.i18n.getUILanguage() || '').split('-')[0].toLowerCase();
      const match = LANGS.find(([code]) => code.split('-')[0] === ui);
      if (match) return match[0];
    } catch {
      /* i18n unavailable */
    }
    return DEFAULTS.targetLang;
  }

  const FLAG_TOASTS = {
    enabled: ['toastEnabledOn', 'toastEnabledOff'],
    translateOutgoing: ['toastOutgoingOn', 'toastOutgoingOff'],
    showOriginal: ['toastOriginalOn', 'toastOriginalOff'],
  };

  function boot() {
    chrome.storage.sync.get(null, (raw) => {
      const stored = {};
      for (const key of Object.keys(DEFAULTS)) {
        if (raw && raw[key] !== undefined) stored[key] = raw[key];
      }
      settings = { ...DEFAULTS, targetLang: preferredTarget(), ...stored };
      document.documentElement.classList.toggle('tsx-show-orig', !!settings.showOriginal);
      buildPanel();
      checkPage();
      observeBody();
      pushConfig();
      scheduleScan();

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') return;
        let changed = null;
        for (const [key, value] of Object.entries(changes)) {
          if (!(key in DEFAULTS)) continue;
          settings = { ...settings, [key]: value.newValue };
          changed = key;
        }
        if (!changed) return;
        syncPanel();
        if (changed === 'showOriginal') {
          document.documentElement.classList.toggle('tsx-show-orig', !!settings.showOriginal);
        } else {
          afterSettingsChange(changed);
        }
        const toast = FLAG_TOASTS[changed];
        if (toast && panel && panel.hidden) {
          showToast(t(settings[changed] ? toast[0] : toast[1]));
        }
      });
    });

    window.addEventListener('message', onPageMessage);

    // The bubble retry state survives a dropped connection; recover by itself.
    window.addEventListener('online', () => {
      if (!settings.enabled || !settings.translateIncoming) return;
      const count = retryFailed();
      if (count) {
        showToast(
          t(count === 1 ? 'toastOnlineOne' : 'toastOnlineMany', [String(count)])
        );
      }
    });

    // The chat view mounts after the landing page; pick it up cheaply too.
    setInterval(() => {
      if (!document.querySelector('.chat-page')) return;
      if (!container || !container.isConnected) checkPage();
    }, 2000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
