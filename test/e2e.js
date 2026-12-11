/*
 * End-to-end test: loads the unpacked extension into a real Chromium build and
 * exercises the content script against a stand-in for the chat DOM.
 *
 *   node test/e2e.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const EXT = path.resolve(__dirname, '..', 'extension');
const PROFILE = path.join(os.tmpdir(), 'tsx-e2e-profile');

const results = [];
let activeContext = null;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });

  const context = await chromium.launchPersistentContext(PROFILE, {
    headless: false,
    locale: 'en-US',
    viewport: { width: 1180, height: 820 },
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--lang=en-US',
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });
  activeContext = context;

  let worker = context.serviceWorkers()[0];
  if (!worker) {
    worker = await context.waitForEvent('serviceworker', { timeout: 15000 }).catch(() => null);
  }
  check('service worker registered', !!worker, worker ? new URL(worker.url()).pathname : 'none');
  if (!worker) throw new Error('The extension service worker never registered.');

  const extensionId = new URL(worker.url()).host;

  // A fresh profile follows the browser UI language (English here); pin the
  // target so the rest of the test keeps a known direction.
  const setup = await context.newPage();
  await setup.goto(`chrome-extension://${extensionId}/src/popup.html`);
  await setup.evaluate(() => chrome.storage.sync.set({ targetLang: 'es', peerLang: 'en' }));
  await setup.waitForTimeout(200);
  await setup.close();

  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });

  await page.goto('https://twostrangers.pages.dev/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  check(
    'panel host injected',
    await page.evaluate(() => !!document.querySelector('#tsx-auto-translate'))
  );

  // Build the same markup the Svelte chat view renders.
  await page.evaluate(() => {
    const pageEl = document.createElement('div');
    pageEl.className = 'chat-page';
    pageEl.innerHTML = `
      <header class="topbar"><div class="topbar__inner"><a class="brand">TwoStrangers</a></div></header>
      <main class="chat"><div class="messages" aria-live="polite"></div></main>
      <form class="composer"><div class="composer__inner">
        <input class="composer__input" placeholder="Say something…"><button class="composer__send" type="submit">Send</button>
      </div></form>`;
    document.body.appendChild(pageEl);

    window.__addMsg = (text, kind = 'them') => {
      const el = document.createElement('div');
      el.className = `msg msg--${kind}`;
      el.textContent = text;
      document.querySelector('.messages').appendChild(el);
      return el;
    };
  });
  await page.waitForTimeout(400);

  check(
    'panel became visible on chat view',
    await page.evaluate(() => document.querySelector('#tsx-auto-translate').hasAttribute('data-visible'))
  );

  // 1. Incoming message gets translated in place.
  const incoming = "hey! i'm from brazil, what about you?";
  await page.evaluate((text) => window.__addMsg(text), incoming);

  let translated = null;
  try {
    await page.waitForFunction(
      () => {
        const el = document.querySelector('.msg--them');
        const tr = el && el.querySelector('.tsx-tr');
        return tr && tr.textContent.trim().length > 0;
      },
      { timeout: 20000 }
    );
    translated = await page.evaluate(() => {
      const el = document.querySelector('.msg--them');
      return {
        text: el.querySelector('.tsx-tr').textContent,
        original: el.dataset.tsxOrig,
        title: el.getAttribute('title'),
        keepOriginalNode: el.querySelector('.tsx-orig').textContent,
        classList: [...el.classList],
      };
    });
  } catch {
    translated = null;
  }

  check('incoming message translated', !!translated, translated ? translated.text : 'timeout');
  if (translated) {
    check('original preserved in .tsx-orig', translated.keepOriginalNode === incoming, translated.keepOriginalNode);
    check('original kept in dataset', translated.original === incoming);
    check('bubble marked as translated', translated.classList.includes('tsx-translated'));
    check(
      'translation differs from source',
      translated.text.trim().toLowerCase() !== incoming.toLowerCase()
    );
  }

  // 2. A second message arrives while the user is in the chat.
  await page.evaluate(() => window.__addMsg('lol that is wild 😂'));
  let second = null;
  try {
    await page.waitForFunction(
      () => document.querySelectorAll('.msg--them .tsx-tr').length >= 2,
      { timeout: 20000 }
    );
    second = await page.evaluate(
      () => document.querySelectorAll('.msg--them')[1].querySelector('.tsx-tr').textContent
    );
  } catch {
    second = null;
  }
  check('second message translated live', !!second, second || 'timeout');

  // 3. Same-language message is left untouched.
  await page.evaluate(() => window.__addMsg('hola, ¿qué tal? yo también estoy aburrido'));
  await page.waitForTimeout(2500);
  const sameLang = await page.evaluate(() => {
    const el = document.querySelectorAll('.msg--them')[2];
    return { state: el.dataset.tsxState, hasTranslation: !!el.querySelector('.tsx-tr') };
  });
  check('same-language message skipped', sameLang.state === 'same' && !sameLang.hasTranslation, JSON.stringify(sameLang));

  // 4. Panel toggles drive the pipeline.
  const panel = page.locator('#tsx-auto-translate');
  await panel.locator('.fab').click();
  check('panel opens', await panel.locator('.panel').isVisible());

  // Switch target language to English and confirm Spanish input goes through.
  await panel.locator('select[data-k=targetLang]').selectOption('en');
  await page.waitForTimeout(300);
  const restored = await page.evaluate(() => {
    const el = document.querySelector('.msg--them');
    return {
      hasTranslation: !!el.querySelector('.tsx-tr'),
      state: el.dataset.tsxState,
    };
  });
  check('switching language resets previous translations', !restored.hasTranslation, JSON.stringify(restored));

  await page.evaluate(() => window.__addMsg('hola amigo, ¿cómo estás hoy?'));
  let toEnglish = null;
  try {
    await page.waitForFunction(
      () => {
        const list = [...document.querySelectorAll('.msg--them')];
        const el = list[list.length - 1];
        const tr = el.querySelector('.tsx-tr');
        return tr && /how|you/i.test(tr.textContent);
      },
      { timeout: 20000 }
    );
    toEnglish = await page.evaluate(() => {
      const list = [...document.querySelectorAll('.msg--them')];
      return list[list.length - 1].querySelector('.tsx-tr').textContent;
    });
  } catch {
    toEnglish = null;
  }
  check('target language switch translates to English', !!toEnglish, toEnglish || 'timeout');

  // 5. Master switch restores originals.
  await panel.locator('input[data-k=enabled]').uncheck();
  await page.waitForTimeout(500);
  const off = await page.evaluate(() => ({
    translations: document.querySelectorAll('.msg .tsx-tr').length,
    origBlocks: document.querySelectorAll('.msg .tsx-orig').length,
  }));
  check('master switch restores original text', off.translations === 0 && off.origBlocks === 0, JSON.stringify(off));

  // 6. Outgoing messages: the content script answers a hook translation request
  //    with the text ready for the peer. (page-hook.js is covered by unit-hook.js.)
  await panel.locator('input[data-k=enabled]').check();
  await panel.locator('input[data-k=translateOutgoing]').check();
  await panel.locator('select[data-k=peerLang]').selectOption('en');
  await page.waitForTimeout(400);

  const outgoing = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const id = 424242;
        const timer = setTimeout(() => resolve(null), 15000);
        window.addEventListener('message', (event) => {
          const data = event.data;
          if (!data || data.__tsx !== 1 || data.dir !== 'to-page') return;
          if (data.type !== 'outgoing-result' || data.id !== id) return;
          clearTimeout(timer);
          resolve(data.text);
        });
        window.postMessage(
          { __tsx: 1, dir: 'to-content', type: 'outgoing-request', id, text: 'hola, ¿cómo estás?' },
          '*'
        );
      })
  );
  check('outgoing translation request answered', !!outgoing, outgoing || 'timeout');
  check('outgoing text translated to peer language', !!outgoing && /how are you/i.test(outgoing), outgoing || '');

  const passthrough = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const id = 424243;
        const timer = setTimeout(() => resolve(null), 15000);
        window.addEventListener('message', (event) => {
          const data = event.data;
          if (!data || data.__tsx !== 1 || data.dir !== 'to-page') return;
          if (data.type !== 'outgoing-result' || data.id !== id) return;
          clearTimeout(timer);
          resolve(data.text);
        });
        window.postMessage(
          { __tsx: 1, dir: 'to-content', type: 'outgoing-request', id, text: 'that is so cool' },
          '*'
        );
      })
  );
  check('message already in peer language is sent unchanged', passthrough === 'that is so cool', String(passthrough));

  // 7. Popup renders with the shared settings.
  const popup = await context.newPage();
  const popupErrors = [];
  popup.on('pageerror', (error) => popupErrors.push(String(error)));
  await popup.goto(`chrome-extension://${extensionId}/src/popup.html`);
  await popup.waitForTimeout(300);
  const popupState = await popup.evaluate(() => ({
    title: document.querySelector('.titles strong').textContent,
    target: document.getElementById('targetLang').value,
    outgoing: document.getElementById('translateOutgoing').checked,
    options: document.getElementById('targetLang').options.length,
  }));
  check('popup loads and mirrors settings', popupState.target === 'en' && popupState.outgoing === true && popupState.options > 10, JSON.stringify(popupState));
  check('popup has no script errors', popupErrors.length === 0, popupErrors.join(' | '));

  // 7b. Keyboard shortcuts go through the service worker; the same handler is
  //     exercised here because CDP keystrokes do not reach browser accelerators.
  const commandPath = await popup.evaluate(async () => {
    const before = (await chrome.storage.sync.get({ showOriginal: false })).showOriginal;
    const response = await chrome.runtime.sendMessage({ type: 'toggle', key: 'showOriginal' });
    const after = (await chrome.storage.sync.get({ showOriginal: false })).showOriginal;
    return { before, after: !!after, response };
  });
  check(
    'shortcut command path flips a setting',
    commandPath.after === !commandPath.before && !!commandPath.response && commandPath.response.ok === true,
    JSON.stringify(commandPath)
  );
  await page.waitForTimeout(500);
  const panelMirror = await page.evaluate(() => {
    const root = document.querySelector('#tsx-auto-translate').shadowRoot;
    return {
      checked: root.querySelector('input[data-k=showOriginal]').checked,
      showing: document.documentElement.classList.contains('tsx-show-orig'),
    };
  });
  check(
    'shortcut change reaches the page immediately',
    panelMirror.checked === commandPath.after && panelMirror.showing === commandPath.after,
    JSON.stringify(panelMirror)
  );
  await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'toggle', key: 'showOriginal' }));
  await popup.close();

  // 8. Peer language is learned from what the stranger writes.
  await page.bringToFront();
  await page.evaluate(() => {
    document.querySelector('.messages').replaceChildren();
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    window.__addMsg('oi, tudo bem com você?', 'them');
    window.__addMsg('eu moro em são paulo, e você?', 'them');
    window.__addMsg('que legal, gosto muito de conversar por aqui', 'them');
  });

  let detected = null;
  try {
    await page.waitForFunction(
      () => {
        const host = document.querySelector('#tsx-auto-translate');
        const select = host && host.shadowRoot && host.shadowRoot.querySelector('select[data-k=peerLang]');
        return select && select.value === 'pt';
      },
      { timeout: 30000 }
    );
    detected = await page.evaluate(() => {
      const root = document.querySelector('#tsx-auto-translate').shadowRoot;
      const toast = root.querySelector('[data-role=toast]');
      return {
        peer: root.querySelector('select[data-k=peerLang]').value,
        toast: toast.hidden ? '' : toast.textContent,
        hint: root.querySelector('[data-role=hint]').textContent,
      };
    });
  } catch {
    detected = null;
  }
  check('peer language detected from messages', !!detected && detected.peer === 'pt', JSON.stringify(detected));
  check('detection surfaces a toast', !!detected && /portugu/i.test(detected.toast), detected ? detected.toast : '');

  // 9. The text actually sent is shown under your own bubble.
  await panel.locator('select[data-k=peerLang]').selectOption('en');
  await panel.locator('input[data-k=showSent]').check();
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__addMsg('hola, ¿cómo estás?', 'me'));

  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const id = 515151;
        const timer = setTimeout(() => resolve(null), 15000);
        window.addEventListener('message', (event) => {
          const data = event.data;
          if (!data || data.__tsx !== 1 || data.dir !== 'to-page') return;
          if (data.type !== 'outgoing-result' || data.id !== id) return;
          clearTimeout(timer);
          resolve(data.text);
        });
        window.postMessage(
          { __tsx: 1, dir: 'to-content', type: 'outgoing-request', id, text: 'hola, ¿cómo estás?' },
          '*'
        );
      })
  );
  await page.waitForTimeout(300);

  const annotation = await page.evaluate(() => {
    const bubbles = [...document.querySelectorAll('.msg--me')];
    const el = bubbles[bubbles.length - 1];
    const note = el && el.querySelector('.tsx-sent');
    return { text: note ? note.textContent : '', marked: el ? el.dataset.tsxSent || '' : '' };
  });
  check('sent text is shown under own bubble', /how are you/i.test(annotation.text), JSON.stringify(annotation));
  check('bubble is marked as annotated', annotation.marked === '1', JSON.stringify(annotation));

  await panel.locator('input[data-k=showSent]').uncheck();
  await page.waitForTimeout(300);
  const annotationsLeft = await page.evaluate(() => document.querySelectorAll('.tsx-sent').length);
  check('hiding sent text clears annotations', annotationsLeft === 0, String(annotationsLeft));

  // 9b. Export the conversation as Markdown.
  const transcriptDownload = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await panel.locator('[data-action=export]').click();
  const transcriptFile = await transcriptDownload;
  let transcript = '';
  if (transcriptFile) transcript = fs.readFileSync(await transcriptFile.path(), 'utf8');
  check(
    'conversation export downloads a file',
    !!transcriptFile,
    transcriptFile ? transcriptFile.suggestedFilename() : 'none'
  );
  check(
    'transcript includes both speakers',
    /^\*\*You:\*\*/m.test(transcript) && /^\*\*Stranger:\*\*/m.test(transcript),
    transcript.slice(0, 120).replace(/\n/g, ' / ')
  );
  check(
    'transcript includes the translation lines',
    /_Translation:_/.test(transcript),
    transcript.slice(0, 200).replace(/\n/g, ' / ')
  );

  // 10. Provider chain lives in the options page and is respected by the worker.
  const optionsPage = await context.newPage();
  const optionErrors = [];
  optionsPage.on('pageerror', (error) => optionErrors.push(String(error)));
  await optionsPage.goto(`chrome-extension://${extensionId}/src/options.html`);
  await optionsPage.waitForTimeout(500);

  const providerRows = await optionsPage.locator('.provider').count();
  const chainText = await optionsPage.locator('#chain').textContent();
  check('options lists every provider', providerRows === 9, String(providerRows));
  check('options shows the active chain', /Google/.test(chainText || ''), chainText || '');

  const cloudApis = await optionsPage.locator('#field-llmApi option').count();
  const localApis = await optionsPage.locator('#field-localApi option').count();
  const protocols = await optionsPage.locator('#field-llmProtocol option').count();
  const refreshButtons = await optionsPage.locator('[data-refresh-models]').count();
  const hasOpenCode = await optionsPage.locator('#field-llmApi option[value="opencode"]').count();
  const hasOpenCodeGo = await optionsPage.locator('#field-llmApi option[value="opencode-go"]').count();
  check(
    'options exposes cloud APIs and local runtimes',
    cloudApis >= 10 && localApis >= 6,
    `cloud ${cloudApis} / local ${localApis}`
  );
  check(
    'model fields stay free text with a catalogue and refresh',
    protocols === 3 && refreshButtons === 2 && (await optionsPage.locator('#models-llm').count()) === 1,
    `protocols ${protocols} / refresh ${refreshButtons}`
  );
  check('OpenCode Zen is a preset', hasOpenCode === 1, String(hasOpenCode));
  check('OpenCode Go is a preset', hasOpenCodeGo === 1, String(hasOpenCodeGo));

  await optionsPage.selectOption('#field-llmApi', 'anthropic');
  await optionsPage.waitForTimeout(300);
  const presetProtocol = await optionsPage.locator('#field-llmProtocol').inputValue();
  check('choosing a preset selects its API type', presetProtocol === 'anthropic', presetProtocol);
  await optionsPage.selectOption('#field-llmApi', 'openai');
  await optionsPage.waitForTimeout(300);

  await optionsPage.locator('[data-refresh-models="llm"]').click();
  let modelStatus = '';
  try {
    await optionsPage.waitForFunction(
      () => {
        const element = document.querySelector('[data-model-status="llm"]');
        return element && element.dataset.kind === 'error';
      },
      { timeout: 10000 }
    );
    modelStatus = await optionsPage.locator('[data-model-status="llm"]').textContent();
  } catch {
    modelStatus = '';
  }
  check('model refresh explains a missing API key', /key|clave/i.test(modelStatus), modelStatus);

  await optionsPage.locator('#diagnose').click();
  let diagStates = null;
  try {
    await optionsPage.waitForFunction(
      () => document.querySelectorAll('#diag li').length >= 9,
      { timeout: 40000 }
    );
    diagStates = await optionsPage.evaluate(() =>
      [...document.querySelectorAll('#diag li')].map((li) => li.dataset.state)
    );
  } catch {
    diagStates = null;
  }
  check(
    'diagnostics render a row per provider',
    !!diagStates && diagStates.length === 9 && diagStates.includes('ok'),
    JSON.stringify(diagStates)
  );

  // 10b. Backup export/import round trip.
  const backupDownload = optionsPage.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await optionsPage.locator('#export').click();
  const backupFile = await backupDownload;
  let backup = null;
  if (backupFile) {
    try {
      backup = JSON.parse(fs.readFileSync(await backupFile.path(), 'utf8'));
    } catch {
      backup = null;
    }
  }
  check(
    'settings export downloads a JSON backup',
    !!backup && backup.app === 'twostrangers-auto-translate' && backup.providers.order.length === 9,
    backup ? Object.keys(backup.settings).join(',') : 'none'
  );

  await optionsPage.evaluate(() => chrome.storage.sync.set({ targetLang: 'pt' }));
  if (backup) {
    await optionsPage.locator('#import-file').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    });
  }
  await optionsPage.waitForTimeout(800);
  const restoredBackup = await optionsPage.evaluate(async () => {
    const stored = await chrome.storage.sync.get({ targetLang: 'es' });
    return { targetLang: stored.targetLang, status: document.getElementById('backup-status').textContent };
  });
  check(
    'settings import restores the backup',
    !!backup && restoredBackup.targetLang === backup.settings.targetLang,
    JSON.stringify(restoredBackup)
  );
  check('import reports a result', /import/i.test(restoredBackup.status), restoredBackup.status);

  // Back to Spanish so the recovered message really needs translating.
  await panel.locator('select[data-k=targetLang]').selectOption('es');
  await page.waitForTimeout(300);

  await optionsPage.evaluate(() =>
    chrome.storage.sync.set({
      providers: {
        order: ['google', 'google-clients5', 'mymemory', 'mozhi', 'deepl', 'libretranslate', 'lingva', 'llm', 'llm-local'],
        enabled: {
          google: false,
          'google-clients5': false,
          mymemory: false,
          mozhi: false,
          deepl: false,
          libretranslate: false,
          lingva: false,
          llm: false,
          'llm-local': false,
        },
      },
    })
  );
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    document.querySelector('.messages').replaceChildren();
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__addMsg('this one should fail everywhere', 'them'));
  let failureShown = false;
  try {
    await page.waitForFunction(() => !!document.querySelector('.msg--them .tsx-retry'), {
      timeout: 25000,
    });
    failureShown = true;
  } catch {
    failureShown = false;
  }
  check('exhausted chain shows the retry state', failureShown);

  await optionsPage.evaluate(() => chrome.storage.sync.remove('providers'));
  await page.waitForTimeout(400);
  if (failureShown) await page.locator('.msg--them .tsx-retry').first().click();

  let recovered = null;
  try {
    await page.waitForFunction(
      () => {
        const node = document.querySelector('.msg--them .tsx-tr');
        return node && node.textContent.trim().length > 0;
      },
      { timeout: 25000 }
    );
    recovered = await page.evaluate(() => {
      const el = document.querySelector('.msg--them');
      return { text: el.querySelector('.tsx-tr').textContent, title: el.title };
    });
  } catch {
    recovered = null;
  }
  check('retry recovers once providers are restored', !!recovered, JSON.stringify(recovered));
  check(
    'tooltip names the provider that answered',
    !!recovered && /Translated with/.test(recovered.title),
    recovered ? recovered.title.replace(/\n/g, ' / ') : ''
  );
  check('options page has no script errors', optionErrors.length === 0, optionErrors.join(' | '));
  await optionsPage.close();

  // 11. No uncaught page errors introduced by the extension.
  const realErrors = pageErrors.filter(
    (text) => !/turnstile|cloudflare|favicon|fontshare|Failed to load resource/i.test(text)
  );
  check('no page errors from extension', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));

  await page.screenshot({ path: path.join(__dirname, 'e2e-chat.png'), fullPage: false });

  await context.close();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (error) => {
  console.error('E2E crashed:', error);
  if (activeContext) await activeContext.close().catch(() => {});
  process.exit(2);
});
