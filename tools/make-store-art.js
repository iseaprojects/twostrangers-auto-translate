/*
 * Chrome Web Store promo art: 440x280 tile and 1400x560 marquee.
 *
 *   node tools/make-store-art.js
 *
 * Renders a local HTML mock with the extension's own palette and the chat
 * screenshot already stored in docs/store/.
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'store');
const TEMP = path.join(OUT, '__art.html');

const PAGE = (variant, copy) => `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  :root {
    --bg: #fdf6e6;
    --ink: #3b2b21;
    --muted: #7b6a5b;
    --line: #e8dcc4;
    --yellow: #f6c445;
    --card: #fffdf7;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body {
    width: ${variant === 'tile' ? 440 : 1400}px;
    height: ${variant === 'tile' ? 280 : 560}px;
    overflow: hidden;
    background:
      radial-gradient(circle at 88% 12%, rgba(246, 196, 69, 0.36), transparent 46%),
      radial-gradient(circle at 8% 96%, rgba(246, 196, 69, 0.18), transparent 40%),
      var(--bg);
    color: var(--ink);
    font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif;
  }
  .wrap {
    height: 100%;
    display: flex;
    align-items: center;
    gap: ${variant === 'tile' ? '24px' : '64px'};
    padding: ${variant === 'tile' ? '26px 28px' : '52px 64px'};
  }
  .left { flex: 1 1 auto; min-width: 0; }
  .brand {
    display: flex;
    align-items: center;
    gap: ${variant === 'tile' ? '9px' : '14px'};
    font-size: ${variant === 'tile' ? '12px' : '20px'};
    font-weight: 600;
    letter-spacing: 0.01em;
  }
  .logo {
    width: ${variant === 'tile' ? '30px' : '52px'};
    height: ${variant === 'tile' ? '30px' : '52px'};
    border-radius: ${variant === 'tile' ? '9px' : '15px'};
    background: var(--ink);
    color: var(--bg);
    display: grid;
    place-items: center;
    font-weight: 800;
    font-size: ${variant === 'tile' ? '12px' : '19px'};
  }
  h1 {
    margin: ${variant === 'tile' ? '16px 0 8px' : '34px 0 18px'};
    font-size: ${variant === 'tile' ? '30px' : '54px'};
    line-height: 1.06;
    letter-spacing: -0.02em;
    font-weight: 800;
  }
  h1 em {
    font-style: normal;
    background: linear-gradient(transparent 62%, var(--yellow) 62%);
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: ${variant === 'tile' ? '12.5px' : '21px'};
    line-height: 1.45;
    max-width: ${variant === 'tile' ? '330px' : '580px'};
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: ${variant === 'tile' ? '6px' : '10px'};
    margin-top: ${variant === 'tile' ? '14px' : '26px'};
  }
  .chip {
    border: 1px solid var(--line);
    background: var(--card);
    border-radius: 999px;
    padding: ${variant === 'tile' ? '4px 9px' : '7px 14px'};
    font-size: ${variant === 'tile' ? '10.5px' : '15px'};
    font-weight: 600;
    color: var(--ink);
  }
  .shot {
    flex: 0 0 auto;
    width: ${variant === 'tile' ? '150px' : '640px'};
    height: ${variant === 'tile' ? '210px' : '400px'};
    border-radius: ${variant === 'tile' ? '12px' : '20px'};
    border: 1px solid var(--line);
    background: url('${copy.shot}') left top / 100% 100% no-repeat;
    box-shadow: 0 ${variant === 'tile' ? '10px 24px' : '24px 60px'} rgba(59, 43, 33, 0.22);
    ${variant === 'tile' ? 'display: none;' : ''}
  }
  .foot {
    position: absolute;
    left: ${variant === 'tile' ? '28px' : '64px'};
    bottom: ${variant === 'tile' ? '16px' : '26px'};
    font-size: ${variant === 'tile' ? '10px' : '14px'};
    color: var(--muted);
    letter-spacing: 0.02em;
  }
</style>
</head>
<body>
  <div class="wrap">
    <div class="left">
      <div class="brand"><span class="logo">2S</span><span>TwoStrangers Auto-Translate</span></div>
      <h1>${copy.h1}</h1>
      <p>${copy.p}</p>
      <div class="chips">
        ${copy.chips.map((chip) => `<span class="chip">${chip}</span>`).join('\n        ')}
      </div>
    </div>
    <div class="shot"></div>
  </div>
  <div class="foot">twostrangers.pages.dev/chat</div>
</body>
</html>`;

const COPY = {
  en: {
    h1: 'Talk to anyone.<br /><em>Read in your language.</em>',
    p: 'Incoming messages translated in place. Yours sent in theirs. The language is detected for you.',
    chips: ['9 providers', 'Cloud or local LLMs', 'English · Español'],
    shot: '01-chat.jpg',
  },
  es: {
    h1: 'Habla con cualquiera.<br /><em>Lee en tu idioma.</em>',
    p: 'Los mensajes que recibes se traducen en el sitio. Los tuyos se envían en su idioma. El idioma se detecta solo.',
    chips: ['9 proveedores', 'LLM en la nube o local', 'Inglés · Español'],
    shot: '01-chat-es.jpg',
  },
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });

  const variants = [
    ['tile', 440, 280, 'tile-440x280'],
    ['marquee', 1400, 560, 'marquee-1400x560'],
  ];

  for (const [code, copy] of Object.entries(COPY)) {
    const suffix = code === 'en' ? '' : `-${code}`;
    for (const [variant, width, height, base] of variants) {
      const name = `${base}${suffix}.jpg`;
      fs.writeFileSync(TEMP, PAGE(variant, copy));
      const page = await browser.newPage({ viewport: { width, height } });
      await page.goto(`file://${TEMP.replace(/\\/g, '/')}`);
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 92 });
      await page.close();
      console.log('saved', name);
    }
  }

  fs.rmSync(TEMP, { force: true });
  await browser.close();
})().catch((error) => {
  fs.rmSync(TEMP, { force: true });
  console.error(error);
  process.exit(1);
});
