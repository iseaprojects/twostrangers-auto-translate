/*
 * Visual check for the per-bubble states: forces the engine to fail (invalid
 * target language) so the retry button can be inspected, then restores it.
 *
 *   node test/states.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const EXT = path.resolve(__dirname, '..', 'extension');
const PROFILE = path.join(os.tmpdir(), 'tsx-states-profile');
const OUT = path.join(__dirname, 'shots');

(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const context = await chromium.launchPersistentContext(PROFILE, {
    headless: false,
    locale: 'en-US',
    viewport: { width: 1000, height: 700 },
    deviceScaleFactor: 2,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--lang=en-US',
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  const worker =
    context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup.html`);
  await popup.evaluate(() => chrome.storage.sync.set({ targetLang: 'es' }));

  const page = await context.newPage();
  await page.goto('https://twostrangers.pages.dev/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  await page.evaluate(() => {
    for (const child of [...document.body.children]) {
      if (child.id === 'tsx-auto-translate') continue;
      child.remove();
    }
    const root = document.createElement('div');
    root.className = 'chat-page';
    root.innerHTML = `
      <header class="topbar"><div class="topbar__inner"><a class="brand"><span class="brand__name">TwoStrangers</span></a></div></header>
      <main class="chat"><div class="messages" aria-live="polite"></div></main>
      <form class="composer"><div class="composer__inner">
        <input class="composer__input" placeholder="Say something…" /><button class="composer__send" type="submit">Send</button>
      </div></form>`;
    document.body.appendChild(root);
    root.querySelectorAll('*').forEach((el) => el.classList.add('svelte-1roe1v9'));
    root.classList.add('svelte-1roe1v9');
  });

  // Offline: every translation provider fails, so the retry state is reached.
  await context.setOffline(true);
  await page.evaluate(() => {
    const list = document.querySelector('.messages');
    for (const [kind, text] of [
      ['them', 'hey, sorry, my connection is terrible tonight'],
      ['them', 'can you still read me?'],
    ]) {
      const bubble = document.createElement('div');
      bubble.className = `msg msg--${kind} svelte-1roe1v9`;
      bubble.textContent = text;
      list.appendChild(bubble);
    }
  });

  const found = await page
    .waitForFunction(() => document.querySelectorAll('.msg--them .tsx-retry').length >= 2, {
      timeout: 60000,
    })
    .then(() => true)
    .catch(() => false);

  console.log('retry UI rendered:', found);
  await page.screenshot({ path: path.join(OUT, 'chat-retry.png') });

  await context.setOffline(false);

  // Coming back online should retry the failed bubbles without any click.
  let recovered = await page
    .waitForFunction(() => !!document.querySelector('.msg--them .tsx-tr'), { timeout: 25000 })
    .then(() => true)
    .catch(() => false);
  let mode = 'automatic (online event)';

  if (!recovered) {
    await page.locator('.msg--them .tsx-retry').first().click();
    recovered = await page
      .waitForFunction(() => !!document.querySelector('.msg--them .tsx-tr'), { timeout: 30000 })
      .then(() => true)
      .catch(() => false);
    mode = 'manual retry';
  }

  const recoveredText = await page
    .evaluate(() => {
      const el = document.querySelector('.msg--them .tsx-tr');
      return el ? el.textContent : '';
    })
    .catch(() => '');
  console.log('retry recovers:', recovered, `(${mode})`, JSON.stringify(recoveredText));

  await context.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
