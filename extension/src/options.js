/* Options page — provider order, configuration and diagnostics. */

import {
  PROVIDERS,
  DEFAULT_PROVIDERS,
  DEFAULT_ORDER,
  normaliseProviders,
  isConfigured,
  providerChain,
  LLM_APIS,
  LLM_LOCAL,
  llmSettings,
} from './providers.js';

const t = (key, substitutions, fallback) =>
  globalThis.tsxI18n ? globalThis.tsxI18n.t(key, substitutions, fallback) : fallback ?? key;

const PROTOCOLS = [
  { value: 'openai', labelKey: 'protocolOpenai', label: 'OpenAI-compatible' },
  { value: 'anthropic', labelKey: 'protocolAnthropic', label: 'Anthropic Messages' },
  { value: 'gemini', labelKey: 'protocolGemini', label: 'Google Gemini' },
];

const FIELD_GROUPS = [
  {
    id: 'deepl',
    title: 'DeepL',
    noteKey: 'groupDeeplNote',
    note: 'Free key (ends in :fx) or paid. 500,000 characters per month on the free plan.',
    fields: [
      {
        key: 'deeplKey',
        labelKey: 'fieldApiKey',
        label: 'API key',
        type: 'password',
        placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx',
      },
    ],
  },
  {
    id: 'mozhi',
    title: 'Mozhi',
    noteKey: 'groupMozhiNote',
    note: 'Free front end. The public instance may rate-limit; change the URL if you use another one.',
    fields: [
      {
        key: 'mozhiUrl',
        labelKey: 'fieldInstance',
        label: 'Instance',
        type: 'url',
        placeholder: 'https://mozhi.aryak.me',
        fallback: 'https://mozhi.aryak.me',
      },
    ],
  },
  {
    id: 'libretranslate',
    title: 'LibreTranslate',
    noteKey: 'groupLibreNote',
    note: 'Your self-hosted server URL, or portal.libretranslate.com with its key.',
    fields: [
      {
        key: 'libreUrl',
        labelKey: 'fieldUrl',
        label: 'URL',
        type: 'url',
        placeholder: 'https://translate.example.com',
      },
      {
        key: 'libreKey',
        labelKey: 'fieldApiKey',
        label: 'API key',
        type: 'password',
        placeholderKey: 'fieldOptional',
        placeholder: 'optional',
      },
    ],
  },
  {
    id: 'lingva',
    title: 'Lingva',
    noteKey: 'groupLingvaNote',
    note: 'Requires your own instance: public ones are down or behind Cloudflare.',
    fields: [
      {
        key: 'lingvaUrl',
        labelKey: 'fieldUrl',
        label: 'URL',
        type: 'url',
        placeholder: 'https://lingva.example.com',
      },
    ],
  },
  {
    id: 'llm',
    titleKey: 'groupLlmTitle',
    title: 'Cloud LLM APIs',
    noteKey: 'groupLlmNote',
    note: 'Pick an API, then load its model list. The model field also accepts any id you type.',
    fields: [
      { key: 'llmApi', labelKey: 'fieldApi', label: 'API', type: 'select', presets: 'cloud' },
      { key: 'llmProtocol', labelKey: 'fieldProtocol', label: 'API type', type: 'protocol' },
      {
        key: 'llmUrl',
        labelKey: 'fieldBaseUrl',
        label: 'Base URL',
        type: 'url',
        placeholder: 'https://api.example.com/v1',
      },
      { key: 'llmModel', labelKey: 'fieldModel', label: 'Model', type: 'model', modelsFor: 'llm' },
      { key: 'llmKey', labelKey: 'fieldApiKey', label: 'API key', type: 'password' },
    ],
  },
  {
    id: 'llm-local',
    titleKey: 'groupLlmLocalTitle',
    title: 'Local runtimes',
    noteKey: 'groupLlmLocalNote',
    note: 'Nothing leaves your machine. Start the server, then load its models.',
    fields: [
      { key: 'localApi', labelKey: 'fieldRuntime', label: 'Runtime', type: 'select', presets: 'local' },
      { key: 'localProtocol', labelKey: 'fieldProtocol', label: 'API type', type: 'protocol' },
      {
        key: 'localUrl',
        labelKey: 'fieldBaseUrl',
        label: 'Base URL',
        type: 'url',
        placeholder: 'http://localhost:11434/v1',
      },
      {
        key: 'localModel',
        labelKey: 'fieldModel',
        label: 'Model',
        type: 'model',
        modelsFor: 'llm-local',
      },
      { key: 'localKey', labelKey: 'fieldApiKey', label: 'API key', type: 'password', placeholderKey: 'fieldOptionalLocal', placeholder: 'optional on local' },
    ],
  },
];

const TAG_LABEL = { public: 'tagPublic', key: 'tagKey', selfhosted: 'tagSelfHosted' };

const $ = (selector) => document.querySelector(selector);

let config = normaliseProviders(null);
let saveTimer = 0;
let modelCache = {};

/* ---------------------------------------------------------- model lists -- */

function presetForGroup(id) {
  return id === 'llm-local'
    ? llmSettings(config, 'local').preset
    : llmSettings(config, 'cloud').preset;
}

function cacheKey(id) {
  const settings = llmSettings(config, id === 'llm-local' ? 'local' : 'cloud');
  return `${id}|${settings.protocol}|${settings.base}`;
}

function cachedModels(id) {
  const entry = modelCache[cacheKey(id)];
  return entry && Array.isArray(entry.models) ? entry.models : [];
}

async function persistModelCache() {
  const keys = Object.keys(modelCache);
  if (keys.length > 30) {
    keys.sort((a, b) => (modelCache[a].at || 0) - (modelCache[b].at || 0));
    for (const key of keys.slice(0, keys.length - 30)) delete modelCache[key];
  }
  await chrome.storage.local.set({ modelCache }).catch(() => {});
}

function fillDatalist(id) {
  const list = document.getElementById(`models-${id}`);
  if (!list) return;
  list.textContent = '';
  for (const model of cachedModels(id)) {
    const option = document.createElement('option');
    option.value = model.id;
    if (model.label && model.label !== model.id) option.label = model.label;
    list.appendChild(option);
  }
}

function updateModelStatus(id) {
  const element = document.querySelector(`[data-model-status="${id}"]`);
  if (!element) return;
  element.textContent = '';
  const models = cachedModels(id);
  if (models.length) {
    element.append(t('modelsLoaded', [String(models.length)]));
  } else {
    element.dataset.kind = '';
  }
  const docs = presetForGroup(id).docs;
  if (docs) {
    if (element.textContent) element.append(' · ');
    const link = document.createElement('a');
    link.href = docs;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.className = 'models-docs';
    link.textContent = t('modelsDocs');
    element.append(link);
  }
}

async function refreshModels(id) {
  const button = document.querySelector(`[data-refresh-models="${id}"]`);
  const status = document.querySelector(`[data-model-status="${id}"]`);
  const settings = llmSettings(config, id === 'llm-local' ? 'local' : 'cloud');
  if (!settings.base) {
    if (status) {
      status.dataset.kind = 'error';
      status.textContent = t('errNoUrl');
    }
    return;
  }
  if (settings.preset.needsKey && !settings.key) {
    if (status) {
      status.dataset.kind = 'error';
      status.textContent = t('errNoKey');
    }
    return;
  }
  const pattern = permissionPattern(id);
  if (pattern) {
    // Called straight from the click handler so Chrome keeps the user gesture.
    await chrome.permissions.request({ origins: [pattern] }).catch(() => false);
  }
  if (button) button.disabled = true;
  if (status) {
    status.dataset.kind = '';
    status.textContent = t('modelsLoading');
  }
  try {
    await flushSave();
    const response = await chrome.runtime.sendMessage({ type: 'models', provider: id });
    if (!response || !response.ok) {
      if (status) {
        status.dataset.kind = 'error';
        status.textContent = (response && response.error) || t('modelsFailed');
      }
      return;
    }
    modelCache[cacheKey(id)] = { at: Date.now(), models: response.models };
    await persistModelCache();
    fillDatalist(id);
    if (status) status.dataset.kind = 'ok';
    updateModelStatus(id);
  } catch (error) {
    if (status) {
      status.dataset.kind = 'error';
      status.textContent = String(error);
    }
  } finally {
    if (button) button.disabled = false;
  }
}

/* ------------------------------------------------------------------ save -- */

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await chrome.storage.sync.set({ providers: config });
    renderChain();
    await refreshPermissions();
  }, 250);
}

async function flushSave() {
  clearTimeout(saveTimer);
  await chrome.storage.sync.set({ providers: config });
  renderChain();
}

/* -------------------------------------------------------------- renderers -- */

function renderProviders() {
  const list = $('#providers');
  list.textContent = '';

  config.order.forEach((id, index) => {
    const provider = PROVIDERS[id];
    if (!provider) return;

    const li = document.createElement('li');
    li.className = 'provider';
    li.dataset.id = id;
    if (config.enabled[id] === false) li.dataset.off = '1';

    const toggle = document.createElement('label');
    toggle.className = 'switch';
    toggle.title = config.enabled[id] === false ? t('optionsEnable') : t('optionsDisable');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = config.enabled[id] !== false;
    input.addEventListener('change', () => {
      config.enabled[id] = input.checked;
      li.toggleAttribute('data-off', !input.checked);
      save();
    });
    toggle.append(input, Object.assign(document.createElement('span'), { className: 'track' }));

    const meta = document.createElement('div');
    meta.className = 'meta';
    const name = document.createElement('strong');
    name.textContent = provider.name;
    const description = document.createElement('span');
    description.textContent =
      t(`provider_${id.replace(/-/g, '')}_desc`, undefined, provider.description) +
      (isConfigured(id, config) ? '' : t('optionsNotConfigured'));
    meta.append(name, description);

    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.dataset.kind = provider.kind;
    tag.textContent = t(TAG_LABEL[provider.kind] || provider.kind, undefined, provider.kind);

    const moves = document.createElement('div');
    moves.className = 'moves';
    for (const [direction, label] of [
      ['up', '↑'],
      ['down', '↓'],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.title = direction === 'up' ? t('optionsMoveUp') : t('optionsMoveDown');
      button.disabled = direction === 'up' ? index === 0 : index === config.order.length - 1;
      button.addEventListener('click', () => {
        const target = direction === 'up' ? index - 1 : index + 1;
        [config.order[index], config.order[target]] = [config.order[target], config.order[index]];
        save();
        renderProviders();
      });
      moves.appendChild(button);
    }

    li.append(toggle, meta, tag, moves);
    list.appendChild(li);
  });
}

function renderChain() {
  const chain = providerChain(config);
  const names = chain.map((id) => PROVIDERS[id].name);
  $('#chain').textContent = names.length
    ? t('optionsChain', [names.join(' → ')])
    : t('optionsChainEmpty');
}

function textControl(group, field) {
  const input = document.createElement('input');
  input.id = `field-${field.key}`;
  input.type = field.type;
  input.placeholder = field.placeholderKey
    ? t(field.placeholderKey, undefined, field.placeholder)
    : field.placeholder || '';
  input.value = config[field.key] || '';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.addEventListener('input', () => {
    config[field.key] = input.value;
    save();
  });
  if (field.type === 'url' && (group.id === 'llm' || group.id === 'llm-local')) {
    const settings = llmSettings(config, group.id === 'llm-local' ? 'local' : 'cloud');
    if (!input.value && settings.base) input.placeholder = settings.base;
    input.addEventListener('change', () => {
      fillDatalist(group.id);
      updateModelStatus(group.id);
    });
  }
  return input;
}

function presetOptions(kind) {
  return (kind === 'local' ? LLM_LOCAL : LLM_APIS).map((preset) => ({
    value: preset.id,
    label: preset.name,
  }));
}

function selectControl(group, field) {
  const select = document.createElement('select');
  select.id = `field-${field.key}`;

  const usesPresets = !!field.presets;
  const options = usesPresets
    ? presetOptions(field.presets)
    : PROTOCOLS.map((protocol) => ({
        value: protocol.value,
        label: t(protocol.labelKey, undefined, protocol.label),
      }));
  for (const option of options) {
    const element = document.createElement('option');
    element.value = option.value;
    element.textContent = option.label;
    select.appendChild(element);
  }

  if (usesPresets) {
    select.value = config[field.key] || options[0].value;
  } else {
    const kind = field.key.startsWith('local') ? 'local' : 'cloud';
    select.value = config[field.key] || llmSettings(config, kind).preset.api;
  }

  select.addEventListener('change', () => {
    config[field.key] = select.value;
    if (usesPresets) {
      const prefix = field.presets === 'local' ? 'local' : 'llm';
      const preset = (field.presets === 'local' ? LLM_LOCAL : LLM_APIS).find(
        (item) => item.id === select.value
      );
      if (preset) config[`${prefix}Protocol`] = preset.api;
      // A preset switch drops any manual base override, otherwise the old URL
      // would silently win over the new preset.
      config[`${prefix}Url`] = '';
    }
    save();
    renderFields();
    refreshPermissions();
  });
  return select;
}

function modelControl(group, field) {
  const holder = document.createElement('div');
  holder.className = 'model-wrap';

  const line = document.createElement('div');
  line.className = 'model-row';

  const input = document.createElement('input');
  input.id = `field-${field.key}`;
  input.type = 'text';
  input.value = config[field.key] || '';
  input.placeholder = t('fieldModelPlaceholder', undefined, 'model id');
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('list', `models-${field.modelsFor}`);
  input.addEventListener('input', () => {
    config[field.key] = input.value;
    save();
  });

  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.className = 'btn btn--small';
  refresh.dataset.refreshModels = field.modelsFor;
  refresh.textContent = t('modelsRefresh');
  refresh.addEventListener('click', () => refreshModels(field.modelsFor));

  const datalist = document.createElement('datalist');
  datalist.id = `models-${field.modelsFor}`;

  const status = document.createElement('p');
  status.className = 'hint';
  status.dataset.modelStatus = field.modelsFor;

  line.append(input, refresh);
  holder.append(line, datalist, status);
  return holder;
}

function renderFields() {
  const container = $('#fields');
  container.textContent = '';

  for (const group of FIELD_GROUPS) {
    const provider = PROVIDERS[group.id];
    if (!provider) continue;

    const wrap = document.createElement('div');
    wrap.className = 'field-group';
    wrap.dataset.group = group.id;

    const title = document.createElement('h3');
    title.textContent = group.titleKey ? t(group.titleKey) : group.title;

    const note = document.createElement('p');
    note.textContent = t(group.noteKey, undefined, group.note);

    wrap.append(title, note);

    for (const field of group.fields) {
      const row = document.createElement('div');
      row.className = 'field';

      const label = document.createElement('label');
      label.textContent = t(field.labelKey, undefined, field.label);
      label.htmlFor = `field-${field.key}`;

      let control;
      if (field.type === 'select' || field.type === 'protocol') control = selectControl(group, field);
      else if (field.type === 'model') control = modelControl(group, field);
      else control = textControl(group, field);

      row.append(label, control);
      wrap.appendChild(row);
    }

    const permission = document.createElement('div');
    permission.className = 'permission';
    permission.dataset.permissionFor = group.id;

    const notice = document.createElement('span');
    notice.textContent = t('optionsPermission');
    const allow = document.createElement('button');
    allow.className = 'btn btn--small';
    allow.type = 'button';
    allow.textContent = t('optionsAllow');
    permission.append(notice, allow);

    allow.addEventListener('click', () => {
      const pattern = permissionPattern(group.id);
      if (!pattern) return;
      chrome.permissions.request({ origins: [pattern] }).then(() => refreshPermissions());
    });

    wrap.appendChild(permission);
    container.appendChild(wrap);
  }

  for (const id of ['llm', 'llm-local']) {
    fillDatalist(id);
    updateModelStatus(id);
  }
}

/* ----------------------------------------------------------- permissions -- */

function originPattern(value, fallback) {
  try {
    const url = new URL(String(value || fallback || '').trim());
    if (!/^https?:$/.test(url.protocol)) return null;
    return `${url.origin}/*`;
  } catch {
    return null;
  }
}

function permissionPattern(id) {
  switch (id) {
    case 'deepl': {
      const key = (config.deeplKey || '').trim();
      if (!key) return null;
      return key.endsWith(':fx') ? 'https://api-free.deepl.com/*' : 'https://api.deepl.com/*';
    }
    case 'mozhi':
      return originPattern(config.mozhiUrl, 'https://mozhi.aryak.me');
    case 'libretranslate':
      return originPattern(config.libreUrl);
    case 'lingva':
      return originPattern(config.lingvaUrl);
    case 'llm': {
      const settings = llmSettings(config, 'cloud');
      if (!settings.base || (settings.preset.needsKey && !settings.key)) return null;
      return originPattern(settings.base);
    }
    case 'llm-local': {
      const settings = llmSettings(config, 'local');
      return settings.base ? originPattern(settings.base) : null;
    }
    default:
      return null;
  }
}

async function refreshPermissions() {
  for (const group of FIELD_GROUPS) {
    const element = document.querySelector(`[data-permission-for="${group.id}"]`);
    if (!element) continue;
    const pattern = permissionPattern(group.id);
    if (!pattern) {
      element.removeAttribute('data-needed');
      continue;
    }
    const granted = await chrome.permissions.contains({ origins: [pattern] }).catch(() => true);
    element.toggleAttribute('data-needed', !granted);
  }
}

/* ---------------------------------------------------------------- backup -- */

const SETTINGS_KEYS = [
  'enabled',
  'translateIncoming',
  'translateOutgoing',
  'showOriginal',
  'showSent',
  'autoPeerLang',
  'targetLang',
  'peerLang',
  'engine',
];

function setBackupStatus(text, kind = '') {
  const element = $('#backup-status');
  element.textContent = text;
  element.dataset.kind = kind;
}

async function exportSettings() {
  const all = (await chrome.storage.sync.get(null)) || {};
  const payload = {
    app: 'twostrangers-auto-translate',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: {},
    providers: normaliseProviders(all.providers),
  };
  for (const key of SETTINGS_KEYS) {
    if (all[key] !== undefined) payload.settings[key] = all[key];
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `twostrangers-settings-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 1000);
  setBackupStatus(t('optionsExported'), 'ok');
}

async function importSettings(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    setBackupStatus(t('optionsImportInvalid'), 'error');
    return;
  }

  const settings = data && data.settings && typeof data.settings === 'object' ? data.settings : {};
  const patch = {};
  let count = 0;
  for (const key of SETTINGS_KEYS) {
    if (!(key in settings)) continue;
    patch[key] = settings[key];
    count += 1;
  }
  if (data && data.providers) {
    patch.providers = normaliseProviders(data.providers);
    count += 1;
  }
  if (!count) {
    setBackupStatus(t('optionsImportEmpty'), 'error');
    return;
  }

  await chrome.storage.sync.set(patch);
  const stored = await chrome.storage.sync.get({ providers: DEFAULT_PROVIDERS });
  config = normaliseProviders(stored.providers);
  renderProviders();
  renderFields();
  renderChain();
  refreshPermissions();
  setBackupStatus(t('optionsImported', [String(count)]), 'ok');
}

/* ---------------------------------------------------------------- diagnose -- */

function renderDiagnostics(results) {
  const list = $('#diag');
  list.textContent = '';

  for (const result of results) {
    const li = document.createElement('li');
    li.dataset.state = result.skipped ? 'skipped' : result.ok ? 'ok' : 'error';

    const name = document.createElement('strong');
    name.textContent = result.name;

    const value = document.createElement('span');
    value.className = 'result';
    if (result.skipped) {
      const reason = result.reason === 'disabled' ? t('diagDisabled') : t('diagUnconfigured');
      value.textContent = t('diagSkipped', [reason]);
    } else if (result.ok) value.textContent = result.text;
    else value.textContent = result.error || t('diagNoResponse');

    const ms = document.createElement('span');
    ms.className = 'ms';
    ms.textContent = result.skipped ? '' : `${result.ms} ms`;

    li.append(name, value, ms);
    list.appendChild(li);
  }
}

async function diagnose() {
  const button = $('#diagnose');
  const list = $('#diag');
  button.disabled = true;
  list.textContent = '';
  const loading = document.createElement('li');
  const loadingText = document.createElement('span');
  loadingText.className = 'result';
  loadingText.textContent = t('diagTesting');
  loading.appendChild(loadingText);
  list.appendChild(loading);

  try {
    const response = await chrome.runtime.sendMessage({ type: 'diagnose' });
    if (!response || !response.ok) {
      list.textContent = '';
      const li = document.createElement('li');
      li.dataset.state = 'error';
      const message = document.createElement('span');
      message.className = 'result';
      message.textContent = (response && response.error) || t('diagNoResponse');
      li.appendChild(message);
      list.appendChild(li);
      return;
    }
    renderDiagnostics(response.results);
  } catch (error) {
    list.textContent = String(error);
  } finally {
    button.disabled = false;
  }
}

/* ------------------------------------------------------------------- boot -- */

async function boot() {
  document.title = t('optionsTitle');
  if (globalThis.tsxI18n) {
    document.documentElement.lang = globalThis.tsxI18n.locale;
    globalThis.tsxI18n.apply(document);
  }

  const stored = await chrome.storage.sync.get({ providers: DEFAULT_PROVIDERS });
  config = normaliseProviders(stored.providers);
  const local = await chrome.storage.local.get({ modelCache: {} }).catch(() => ({ modelCache: {} }));
  modelCache = local && typeof local.modelCache === 'object' && local.modelCache ? local.modelCache : {};

  renderProviders();
  renderFields();
  renderChain();
  refreshPermissions();

  $('#diagnose').addEventListener('click', diagnose);

  $('#export').addEventListener('click', () => {
    exportSettings().catch((error) => setBackupStatus(String(error), 'error'));
  });

  $('#import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) importSettings(file);
  });

  $('#reset').addEventListener('click', () => {
    config.order = [...DEFAULT_ORDER];
    config.enabled = Object.fromEntries(DEFAULT_ORDER.map((id) => [id, true]));
    save();
    renderProviders();
    renderChain();
  });
}

boot();
