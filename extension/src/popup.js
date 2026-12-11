/* Popup — mirrors the on-page panel, backed by the same chrome.storage keys. */

const t = (key, substitutions, fallback) =>
  globalThis.tsxI18n ? globalThis.tsxI18n.t(key, substitutions, fallback) : fallback ?? key;

const DEFAULTS = {
  enabled: true,
  translateIncoming: true,
  translateOutgoing: false,
  showOriginal: false,
  showSent: true,
  autoPeerLang: true,
  targetLang: 'es',
  peerLang: 'en',
  engine: 'google',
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

const fields = {
  enabled: 'checkbox',
  translateIncoming: 'checkbox',
  translateOutgoing: 'checkbox',
  showOriginal: 'checkbox',
  showSent: 'checkbox',
  autoPeerLang: 'checkbox',
  targetLang: 'select',
  peerLang: 'select',
  engine: 'select',
};

const statusEl = document.getElementById('status');

function setStatus(text, kind = '') {
  statusEl.textContent = text;
  if (kind) statusEl.dataset.kind = kind;
  else delete statusEl.dataset.kind;
}

function fillSelect(select, selected) {
  select.innerHTML = LANGS.map(
    ([code, name]) =>
      `<option value="${code}"${code === selected ? ' selected' : ''}>${name}</option>`
  ).join('');
}

function render(settings) {
  for (const [key, type] of Object.entries(fields)) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (type === 'checkbox') el.checked = !!settings[key];
    else el.value = settings[key];
  }
  if (!settings.enabled) setStatus(t('popupOff'), '');
  else if (settings.engine === 'builtin' && !settings.translateIncoming && !settings.translateOutgoing) {
    setStatus(t('popupLocalHint'), '');
  }
}

function load() {
  chrome.storage.sync.get(DEFAULTS, (stored) => {
    const settings = { ...DEFAULTS, ...(stored || {}) };
    fillSelect(document.getElementById('targetLang'), settings.targetLang);
    fillSelect(document.getElementById('peerLang'), settings.peerLang);
    render(settings);
  });
}

for (const [key, type] of Object.entries(fields)) {
  const el = document.getElementById(key);
  if (!el) continue;
  el.addEventListener('change', () => {
    const value = type === 'checkbox' ? el.checked : el.value;
    chrome.storage.sync.set({ [key]: value });
    if (key === 'enabled') {
      setStatus(value ? t('popupOnHint') : t('popupOff'), value ? 'ok' : '');
    }
  });
}

document.getElementById('test').addEventListener('click', () => {
  const button = document.getElementById('test');
  button.disabled = true;
  setStatus(t('popupTesting'), '');
  chrome.storage.sync.get(DEFAULTS, (stored) => {
    const settings = { ...DEFAULTS, ...(stored || {}) };
    const text = 'hey! are you from around here?';
    chrome.runtime.sendMessage(
      { type: 'translate', text, target: settings.targetLang, source: 'auto', engine: 'google' },
      (response) => {
        button.disabled = false;
        if (chrome.runtime.lastError) {
          setStatus(t('popupError', [chrome.runtime.lastError.message]), 'error');
          return;
        }
        if (!response || !response.ok) {
          setStatus(
            t('popupError', [(response && response.error) || t('diagNoResponse')]),
            'error'
          );
          return;
        }
        setStatus(
          t('popupTestResult', [
            text,
            response.text,
            response.source,
            settings.targetLang,
          ]),
          'ok'
        );
      }
    );
  });
});

load();

document.getElementById('options').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

document.title = t('extName');
if (globalThis.tsxI18n) {
  document.documentElement.lang = globalThis.tsxI18n.locale;
  globalThis.tsxI18n.apply(document);
}
