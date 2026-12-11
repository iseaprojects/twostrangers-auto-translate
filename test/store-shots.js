/*
 * Chrome Web Store screenshots: exactly 1280x800, one set per listing locale.
 *
 *   node test/store-shots.js
 *
 * Writes docs/store/*.jpg so the listing can be filled without re-capturing.
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const EXT = path.resolve(__dirname, '..', 'extension');
const OUT = path.resolve(__dirname, '..', 'docs', 'store');
const VIEWPORT = { width: 1280, height: 800 };

const MESSAGES = [
  ['them', "hey! i'm 19 from brazil, you?"],
  ['me', 'hola! 22 desde madrid 👋'],
  ['them', 'nice. what are you doing up so late?'],
  ['me', 'trabajando en una extensión para traducir este chat jaja'],
  ['them', "wait, it translates what i'm typing? that's actually kind of amazing"],
];

const CHAT_MARKUP = `
  <header class="topbar"><div class="topbar__inner">
    <a class="brand"><span class="brand__name">TwoStrangers</span></a>
    <span class="online">1,204+ online</span>
  </div></header>
  <div class="bar"><div class="peer">Connected to a stranger in Brazil! Say hi!</div></div>
  <main class="chat"><div class="messages" aria-live="polite"></div></main>
  <form class="composer"><div class="composer__inner">
    <button class="btn-next" type="button">Next</button>
    <input class="composer__input" placeholder="Say something…" />
    <button class="composer__send" type="submit">Send</button>
  </div></form>`;

async function capture(locale, suffix) {
  const profile = path.join(os.tmpdir(), `tsx-store-${suffix}`);
  fs.rmSync(profile, { recursive: true, force: true });

  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    locale,
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      `--lang=${locale}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  const worker =
    context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;

  const setup = await context.newPage();
  await setup.goto(`chrome-extension://${extensionId}/src/popup.html`);
  await setup.evaluate(() => chrome.storage.sync.set({ targetLang: 'es', peerLang: 'en' }));
  await setup.close();

  const page = await context.newPage();
  await page.goto('https://twostrangers.pages.dev/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);

  await page.evaluate((markup) => {
    for (const child of [...document.body.children]) {
      if (child.id === 'tsx-auto-translate') continue;
      child.remove();
    }
    const root = document.createElement('div');
    root.className = 'chat-page';
    root.innerHTML = markup;
    document.body.appendChild(root);
    root.querySelectorAll('*').forEach((el) => el.classList.add('svelte-1roe1v9'));
    root.classList.add('svelte-1roe1v9');
    return null;
  }, CHAT_MARKUP);

  await page.evaluate((messages) => {
    const list = document.querySelector('.messages');
    for (const [kind, text] of messages) {
      const bubble = document.createElement('div');
      bubble.className = `msg msg--${kind} svelte-1roe1v9`;
      bubble.textContent = text;
      list.appendChild(bubble);
    }
  }, MESSAGES);

  await page.waitForFunction(
    () => document.querySelectorAll('.msg--them .tsx-tr').length >= 2,
    { timeout: 25000 }
  );

  const panel = page.locator('#tsx-auto-translate');
  await panel.locator('.fab').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, `01-chat${suffix}.jpg`), type: 'jpeg', quality: 90 });

  if (suffix === '') {
    // Failure state, for the "what happens when providers are down" shot.
    await context.setOffline(true);
    await page.evaluate(() => {
      const list = document.querySelector('.messages');
      for (const text of ['hey, sorry, my connection is terrible tonight', 'can you still read me?']) {
        const bubble = document.createElement('div');
        bubble.className = 'msg msg--them svelte-1roe1v9';
        bubble.textContent = text;
        list.appendChild(bubble);
      }
    });
    await page
      .waitForFunction(() => document.querySelectorAll('.msg--them .tsx-retry').length >= 2, {
        timeout: 60000,
      })
      .catch(() => null);
    await page.screenshot({ path: path.join(OUT, '03-retry.jpg'), type: 'jpeg', quality: 90 });
    await context.setOffline(false);
  }

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/src/options.html`);
  await options.waitForTimeout(700);
  await options.screenshot({ path: path.join(OUT, `02-providers${suffix}.jpg`), type: 'jpeg', quality: 90 });

  await options.click('#diagnose');
  await options
    .waitForFunction(() => document.querySelectorAll('#diag li').length >= 8, { timeout: 40000 })
    .catch(() => null);
  await options.evaluate(() => {
    const card = document.querySelectorAll('.card')[2];
    const top = card.getBoundingClientRect().top + window.scrollY - 24;
    window.scrollTo(0, top);
    return { top, y: window.scrollY };
  }).then((info) => console.log('diagnostics scroll', JSON.stringify(info)));
  await options.waitForTimeout(300);
  await options.screenshot({ path: path.join(OUT, `04-diagnostics${suffix}.jpg`), type: 'jpeg', quality: 90 });

  await context.close();
  console.log('captured', locale);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await capture('en-US', '');
  await capture('es-ES', '-es');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
