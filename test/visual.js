/*
 * Visual check: renders a chat view with the site's own stylesheet, lets the
 * extension translate it, and saves screenshots of both display modes.
 *
 *   node test/visual.js                 # English UI
 *   $env:TSX_LOCALE="es-ES"; node test/visual.js   # Spanish UI
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const EXT = path.resolve(__dirname, '..', 'extension');
const PROFILE = path.join(os.tmpdir(), 'tsx-visual-profile');
const OUT = path.join(__dirname, 'shots');
const LOCALE = process.env.TSX_LOCALE || 'en-US';
const SUFFIX = LOCALE.toLowerCase().startsWith('es') ? '-es' : '';

const MESSAGES = [
  ['them', "hey! 19m from brazil, you?"],
  ['me', 'hola! 22 desde madrid 👋'],
  ['them', 'nice. what are you doing up so late?'],
  ['me', 'trabajando en una extensión para traducir este chat jaja'],
  ['them', "wait, it translates what i'm typing? that's actually kind of amazing"],
  ['them', 'does it work both ways or only for you?'],
];

(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const context = await chromium.launchPersistentContext(PROFILE, {
    headless: false,
    locale: LOCALE,
    viewport: { width: 1000, height: 780 },
    deviceScaleFactor: 2,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      `--lang=${LOCALE}`,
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

  await page.evaluate((messages) => {
    for (const child of [...document.body.children]) {
      if (child.id === 'tsx-auto-translate') continue;
      child.remove();
    }
    const root = document.createElement('div');
    root.className = 'chat-page';
    root.innerHTML = `
      <header class="topbar"><div class="topbar__inner">
        <a class="brand"><span class="brand__name">TwoStrangers</span></a>
        <span class="online">1,204+ online</span>
      </div></header>
      <div class="bar"><div class="peer">Connected to a stranger in 🇧🇷 Brazil! Say hi!</div></div>
      <main class="chat"><div class="messages" aria-live="polite"></div></main>
      <form class="composer"><div class="composer__inner">
        <button class="btn-next" type="button">Next</button>
        <input class="composer__input" placeholder="Say something…" />
        <button class="composer__send" type="submit">Send</button>
      </div></form>`;
    document.body.appendChild(root);

    // The site's stylesheet is scoped per component, so mirror the scope class
    // the chat view uses in this build.
    root.querySelectorAll('*').forEach((el) => el.classList.add('svelte-1roe1v9'));
    root.classList.add('svelte-1roe1v9');

    const list = root.querySelector('.messages');
    for (const [kind, text] of messages) {
      const bubble = document.createElement('div');
      bubble.className = `msg msg--${kind} svelte-1roe1v9`;
      bubble.textContent = text;
      list.appendChild(bubble);
    }
  }, MESSAGES);

  await page.waitForFunction(
    () => document.querySelectorAll('.msg--them .tsx-tr').length >= 4,
    { timeout: 25000 }
  );

  const panel = page.locator('#tsx-auto-translate');
  await panel.locator('.fab').click();
  await page.waitForTimeout(300);

  await page.screenshot({ path: path.join(OUT, `chat-translated${SUFFIX}.png`) });

  await panel.locator('input[data-k=showOriginal]').check();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `chat-with-original${SUFFIX}.png`) });

  const options = await context.newPage();
  await options.setViewportSize({ width: 900, height: 1250 });
  await options.goto(`chrome-extension://${extensionId}/src/options.html`);
  await options.waitForTimeout(600);
  await options.screenshot({ path: path.join(OUT, `options${SUFFIX}.png`), fullPage: true });
  await options.close();

  await context.close();
  console.log('saved', OUT, LOCALE);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
