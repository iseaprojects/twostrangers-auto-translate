<div align="center">

<img src="extension/icons/128.png" width="84" height="84" alt="TwoStrangers Auto-Translate icon" />

<h1>TwoStrangers Auto-Translate</h1>

<p><strong>Talk to anyone. Read in your language.</strong><br />
Real-time, two-way translation for the <a href="https://twostrangers.pages.dev/chat">TwoStrangers</a> chat.</p>

<p>
  <a href="https://github.com/iseaprojects/twostrangers-auto-translate/releases/latest"><img src="https://img.shields.io/github/v/release/iseaprojects/twostrangers-auto-translate?style=for-the-badge&amp;labelColor=3b2b21&amp;color=f6c445" alt="Latest release" /></a>
  <a href="https://github.com/iseaprojects/twostrangers-auto-translate/actions/workflows/tests.yml"><img src="https://img.shields.io/github/actions/workflow/status/iseaprojects/twostrangers-auto-translate/tests.yml?branch=main&amp;style=for-the-badge&amp;label=tests&amp;labelColor=3b2b21&amp;color=6ac36a" alt="Tests" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/iseaprojects/twostrangers-auto-translate?style=for-the-badge&amp;labelColor=3b2b21&amp;color=6ac36a" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/Manifest-V3-f6c445?style=for-the-badge&amp;labelColor=3b2b21" alt="Manifest V3" />
</p>

<p><a href="README.es.md">Leer en español →</a> · <a href="#install">Install</a> · <a href="#features">Features</a> · <a href="#screenshots">Screenshots</a> · <a href="#development">Development</a></p>

</div>

<img src="docs/store/marquee-1400x560.jpg" alt="TwoStrangers Auto-Translate: talk to anyone, read in your language" width="100%" />

TwoStrangers pairs you with a stranger and drops you into a chat with no shared language. This extension fixes the chat: **their messages arrive in your language, yours leave in theirs**, and the language pair is detected while you talk.

**Nine providers · cloud and local LLMs · on-device engine · peer-language detection · transcript export · English/Spanish UI · zero backend.**

## Features

| Feature | What it does |
| --- | --- |
| 🌍 **Translate incoming** | Every bubble from the stranger is replaced by the translation, in place. The original stays in the tooltip and, optionally, above the text. |
| ✍️ **Translate outgoing** | Wraps `WebSocket.prototype.send` and sends your message already translated into the peer's language. You still see exactly what you typed. |
| 🧭 **Detect the peer's language** | Learns from what they write (70% of the last 8 messages, minimum 3) and switches *They speak* by itself, with a toast. Resets when a new stranger arrives. |
| 👀 **Show what was sent** | Under your own bubbles, in small type: the exact text the other person receives. |
| 🔁 **Per-bubble state** | Animated dots while translating, a **Retry** button when the whole chain fails, and automatic retry when the connection comes back. |
| 🔌 **Nine providers** | Google (two endpoints), MyMemory, Mozhi, DeepL, LibreTranslate, Lingva, any cloud LLM API and any local runtime. Reorder, enable and test them from the options page. |
| 💻 **On-device engine** | Chrome's Translator API keeps the text in the browser. The panel shows the language-pack download percentage. |
| ⌨️ **Keyboard shortcuts** | `Alt+T` translation, `Alt+Shift+T` translated sending, `Alt+Shift+O` original text. |
| 💾 **Transcript export** | **Save conversation (.md)** writes every message with its translation and the text that was sent. |
| 🌐 **Localized UI** | English and Spanish, following the browser language. Adding another locale is one JSON file. |

## Screenshots

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/chat.png" width="100%" alt="Chat translated in place with the panel open" /><br /><sub>Their English arrives as Spanish, translated in place.</sub></td>
    <td align="center" width="50%"><img src="docs/original.png" width="100%" alt="Original text shown above each translation" /><br /><sub><b>Show original</b> puts the source above every translation.</sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="docs/store/03-retry.jpg" width="100%" alt="Failed bubbles with a retry button" /><br /><sub>A bubble that exhausted the chain keeps its <b>Retry</b> button.</sub></td>
    <td align="center" width="50%"><img src="docs/store/01-chat-es.jpg" width="100%" alt="Spanish interface" /><br /><sub>The whole interface follows your browser language.</sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="docs/store/02-providers.jpg" width="100%" alt="Provider order and configuration" /><br /><sub>Reorder, disable and configure the nine providers.</sub></td>
    <td align="center" width="50%"><img src="docs/store/04-diagnostics.jpg" width="100%" alt="Provider diagnostics with latency" /><br /><sub><b>Test providers</b> shows result and latency for each one.</sub></td>
  </tr>
</table>

## Install

### From a release (recommended)

1. Download `twostrangers-auto-translate-<version>.zip` from [Releases](https://github.com/iseaprojects/twostrangers-auto-translate/releases/latest).
2. Unzip it into a folder you will keep — Chrome reads the files from disk.
3. Open `chrome://extensions`, enable **Developer mode**, press **Load unpacked** and pick that folder.
4. Open <https://twostrangers.pages.dev/chat>. A small **ES** button appears in the bottom-right corner.

Works in any Chromium browser (Chrome 120+, Edge, Brave, Opera).

> [!NOTE]
> Firefox is not supported: the extension relies on Manifest V3 `world: "MAIN"` content scripts.

### From source

```bash
git clone https://github.com/iseaprojects/twostrangers-auto-translate.git
```

Then load the `extension/` folder as an unpacked extension.

> [!TIP]
> The panel follows your browser language and picks the matching target language. **Send translated** is off by default because it changes what the other person reads.

## Use

The **ES** button (it shows your target language code) opens the panel:

- **My language** — what you want to read.
- **They speak** — the language your messages are translated into. With *Detect language* on, it changes by itself.
- **Engine** — *Google* (cloud, instant) or *Chrome on-device* (private, needs a one-time language-pack download).
- **Save conversation (.md)** — exports the chat with originals, translations and sent text.
- **Retry failed** appears only when a bubble exhausted the chain.

Everything is mirrored in the toolbar popup. Provider order, keys and diagnostics live under **Providers and backups**.

## Providers

Translation runs through a chain: each provider is tried in order until one answers, with a 16 s total deadline, an 8 s per-request timeout, request pacing and an LRU cache. A dead provider never blocks a message.

| Provider | Type | Configuration |
| --- | --- | --- |
| Google (`translate_a/single`) | Public | — |
| Google (clients5) | Public | — |
| DeepL | API key | Free key (ends in `:fx`) or paid |
| MyMemory | Public | Daily quota per IP |
| Mozhi | Public | Instance URL |
| LibreTranslate | Self-hosted | URL + optional key |
| Lingva | Self-hosted | Instance URL |
| LLM API | Cloud API key | API preset + model (catalogue fetched live) |
| LLM (local) | Local runtime | Runtime preset + model, no key |

LLM support is split in two. **LLM API** talks to hosted services — OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral, Groq, xAI, Together, OpenRouter, Cerebras and OpenCode Zen — over three wire protocols: OpenAI-compatible, Anthropic Messages and Gemini. **LLM (local)** covers Ollama, LM Studio, llama.cpp, vLLM, LocalAI and Jan. Every entry also accepts a custom base URL, the protocol can be switched for self-hosted gateways, and the API key is optional where the endpoint does not need one.

Models are not hardcoded. **Refresh** asks the endpoint for its own `/models` catalogue (with the stored key) and fills the suggestions; the field stays free text, so an id the API does not report yet can still be typed. The catalogue is cached per endpoint in `chrome.storage.local`. Cloud APIs need `https://…` host permission, local runtimes need `http://…`, and both are requested one origin at a time when you press **Refresh** or **Allow**.

> [!NOTE]
> OpenCode Go is deliberately not a preset: it is sold as a coding-agent plan, requires an `x-opencode-session` header and its terms restrict other traffic. OpenCode Zen (pay-as-you-go) is the supported preset.

**Test providers** runs one sample translation per configured provider and shows result and latency — the fastest way to see which public instances are alive today.

## How it works

- **Incoming** — a `MutationObserver` watches `.chat .messages`. Each `div.msg.msg--them` is translated in place: the original text node is moved into `span.tsx-orig` and the translation appended as `span.tsx-tr`, so Svelte keeps owning its node. `data-tsx-state` makes the whole pipeline idempotent.
- **Outgoing** — `page-hook.js` runs in the page's MAIN world, wraps `WebSocket.prototype.send`, and serializes chat payloads (`{t:"msg",m}`) per socket so messages leave in the order they were typed. If translation takes more than 6 s, the original is sent.
- **Language detection** — providers report the detected source language; rolling agreement over recent messages updates the peer language.
- **Localization** — `_locales/en` and `_locales/es`; `chrome.i18n` is used in the content script, the options page, the popup and the service worker. Provider failures travel as codes so the MAIN world does not need i18n.
- **Privacy** — see [PRIVACY.md](PRIVACY.md). No analytics, no backend.

## Development

Requirements: Node 20+ and a Chromium browser. The extension itself has no dependencies and no build step.

| Script | What it runs |
| --- | --- |
| `npm test` | page hook, provider adapters and locale catalogs |
| `npm run test:e2e` | real Chromium with the extension loaded |
| `npm run shots` | README screenshots (`TSX_LOCALE=es-ES` for Spanish) |
| `npm run states` | retry state and automatic recovery when offline |
| `npm run store:shots` | Chrome Web Store screenshots (1280×800) |
| `npm run store:art` | promo tile (440×280) and marquee (1400×560) |
| `npm run package` | `dist/twostrangers-auto-translate-<version>.zip` |

`test:e2e` and the visual scripts need `playwright-core`:

```bash
npm install --no-save playwright-core
node test/e2e.js
```

They launch a headed Chromium with the unpacked extension and drive a stand-in for the chat DOM on the real site. The suite covers translation in both directions, language switching, restoring originals, peer-language detection, sent-text annotations, per-bubble retry through an exhausted provider chain, the nine-provider options page, LLM preset and model-list controls, settings backup, transcript export, the command path and page errors.

The Chrome Web Store listing copy, permission justifications, screenshots and promo art live in [STORE.md](STORE.md).

```
extension/
  manifest.json          MV3, default_locale, commands, two content scripts
  _locales/{en,es}/      UI strings
  src/i18n.js            chrome.i18n helper (+ DOM applier)
  src/providers.js       provider registry, pure adapters
  src/background.js      service worker: chain, cache, pacing, commands
  src/content.js         observer, bubble translation, panel
  src/page-hook.js       MAIN world: WebSocket patch, on-device engine
  src/options.*          provider order, config, diagnostics, backup
  src/popup.*            toolbar popup
  icons/                 PNG icons (generated by tools/make-icons.js)
test/                    unit, provider, e2e, visual and store captures
tools/                   icons, ZIP packager, i18n check, store art
```

### Adding a language

Copy `extension/_locales/en/messages.json` to `extension/_locales/<code>/messages.json`, translate the values, and add the language to the `LANGS` list in `src/content.js` and `src/popup.js` if it is not there yet. `npm run test:i18n` fails on any key mismatch.

## Limitations

- The Google endpoint is public but unofficial; heavy bursts can return `429`. The chain and pacing handle it, and the options page shows which provider is alive.
- Public third-party instances (Mozhi, public Lingva servers) are run by volunteers and can disappear without notice.
- Translated sending is opt-in because it changes what the other person reads.
- Only the chat messages are translated, not the site's buttons.
- The on-device engine needs Chrome 138+ and downloads a language pack per pair.

## Contributing

Issues and pull requests are welcome. Run `npm test` before opening a PR; the e2e suite needs a Chromium and about a minute.

## License

MIT — see [LICENSE](LICENSE).

Not affiliated with TwoStrangers. If a conversation matters, let the other person know a translation engine is in the middle.

<div align="center">
<sub><a href="https://github.com/iseaprojects/twostrangers-auto-translate/issues">Report an issue</a> · <a href="https://github.com/iseaprojects/twostrangers-auto-translate/releases">Releases</a> · <a href="README.es.md">Español</a></sub>
</div>
