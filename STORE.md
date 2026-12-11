# Chrome Web Store listing

Everything needed to publish the extension, kept in the repository so the
listing can be filled without re-capturing anything. Assets live in
[`docs/store/`](docs/store).

## Item

| Field | Value |
| --- | --- |
| Name | `TwoStrangers Auto-Translate` |
| Summary (132 chars max) | `Translate the TwoStrangers chat both ways: 9 providers, cloud or local LLMs, auto detection and a private on-device engine.` |
| Category | Productivity |
| Language | English (default) · Spanish |
| Icon | `extension/icons/128.png` |
| Homepage | <https://github.com/iseaprojects/twostrangers-auto-translate> |
| Support | <https://github.com/iseaprojects/twostrangers-auto-translate/issues> |
| Privacy policy | <https://github.com/iseaprojects/twostrangers-auto-translate/blob/main/PRIVACY.md> |

## Detailed description

```text
Talk to anyone on TwoStrangers without sharing a language.

TwoStrangers Auto-Translate translates the chat at twostrangers.pages.dev in
real time, in both directions:

• Incoming messages appear in your language, in place, with the original one
  hover away.
• Your messages are sent already translated into the other person's language.
  You keep seeing what you typed.
• The stranger's language is detected from what they write, so you do not have
  to pick it.

NINE PROVIDERS, ONE CHAIN
Google (two endpoints), MyMemory, Mozhi, DeepL, LibreTranslate, Lingva, any
cloud LLM API and any local LLM runtime. Cloud APIs cover OpenAI, Anthropic,
Google Gemini, DeepSeek, Mistral, Groq, xAI, Together, OpenRouter, Cerebras and
OpenCode Zen / Go; local runtimes cover Ollama, LM Studio, llama.cpp, vLLM,
LocalAI and Jan. Providers are tried in order until one answers, with request pacing, a
cache and an 8-second timeout per provider. A dead service never blocks a
message. You can reorder, disable and test each provider, and see its latency,
from the options page.

MODELS THAT DO NOT GO STALE
Pick the API and press Refresh: the extension asks that endpoint for its own
model catalogue and fills the suggestions. The model field stays free text, so
a brand-new id can be typed before the API lists it. Every provider accepts a
custom base URL and one of three protocols (OpenAI-compatible, Anthropic
Messages, Gemini).

PRIVATE BY DESIGN
No account, no backend, no analytics. Settings and keys stay in Chrome's synced
storage. Prefer to keep the text on your machine? Switch to the Chrome on-device
engine: translation runs locally after a one-time language-pack download, and
the panel shows the progress. For anything else, a self-hosted LibreTranslate,
Lingva or local LLM endpoint asks for host permission individually.

BUILT FOR LONG CHATS
• Per-bubble state: animated dots while translating, a Retry button when every
  provider fails, and automatic retry when the connection comes back.
• Save the conversation as Markdown with originals, translations and the exact
  text that was sent.
• Keyboard shortcuts: Alt+T translation, Alt+Shift+T translated sending,
  Alt+Shift+O original text.
• English and Spanish interface, following your browser language.

WORKS WHERE YOU CHAT
Chrome 120+, Edge, Brave and Opera. Open twostrangers.pages.dev/chat and press
the ES button in the bottom-right corner.

Not affiliated with TwoStrangers. Translated sending is opt-in because it
changes what the other person reads.
```

## Screenshots (1280×800, in order)

1. `docs/store/01-chat.jpg` — chat translated with the panel open.
2. `docs/store/02-providers.jpg` — provider order, tags and configuration.
3. `docs/store/04-diagnostics.jpg` — **Test providers** with live latency.
4. `docs/store/03-retry.jpg` — failed bubbles with Retry and the error status.
5. `docs/store/01-chat-es.jpg` — Spanish interface.

The Spanish provider page (`02-providers-es.jpg`, `04-diagnostics-es.jpg`) is
available for the localized listing.

## Promo art

| Asset | File |
| --- | --- |
| Small promo tile 440×280 | `docs/store/tile-440x280.jpg` |
| Small promo tile 440×280 (Spanish) | `docs/store/tile-440x280-es.jpg` |
| Marquee 1400×560 | `docs/store/marquee-1400x560.jpg` |
| Marquee 1400×560 (Spanish) | `docs/store/marquee-1400x560-es.jpg` |

Regenerate with `npm run store:shots` and `npm run store:art`.

## Permission justifications

| Permission | Justification |
| --- | --- |
| `storage` | Saves the user's language pair, toggles, provider order and provider keys. Keys never leave `chrome.storage.sync`. |
| `https://twostrangers.pages.dev/*` | Reads the chat bubbles to translate them in place and wraps the page WebSocket so outgoing messages can be translated. No other site is read. |
| `https://translate.googleapis.com/*`, `https://clients5.google.com/*`, `https://api.mymemory.translated.net/*`, `https://mozhi.aryak.me/*` | Default public translation providers. Only the text being translated is sent. |
| `optional_host_permissions` (`https://*/*`, `http://*/*`) | Requested one origin at a time, only when the user configures a self-hosted or cloud provider (DeepL proxies, LibreTranslate, Lingva, an LLM API) or a local runtime on `http://localhost`. Denying it leaves the defaults working. |

No `tabs`, no `scripting`, no `webRequest`, no remote code, no evaluation.

## Privacy practices questionnaire

- **Single purpose:** translate the messages of the TwoStrangers chat, in both
  directions, inside the page.
- **Does the item collect user data?** No data is collected by the developer.
  The extension has no server. The text being translated is transmitted to the
  translation provider the user selected (Google, MyMemory, DeepL, or the user's
  own server) solely to perform that translation; see `PRIVACY.md`.
- **Data types:** website content (chat text) is processed to provide the
  translation; it is not stored by the developer, not sold, and not used for
  advertising, credit or lending.
- **Remote code:** No. All JavaScript ships inside the package.
- **Certification:** the extension does not use or transfer data for purposes
  unrelated to its single purpose.

## Reviewer test instructions

1. Install the extension and open <https://twostrangers.pages.dev/chat>.
2. The **ES** button appears in the bottom-right corner; click it to open the
   panel.
3. Without a chat partner, open the toolbar popup and press **Test translation**
   — it runs a sample sentence through the provider chain and shows the result
   and provider. The options page (**Providers and backups → Test providers**)
   tests every configured provider with latency.
4. To see bubble translation, wait to be paired with a stranger; incoming
   messages are translated automatically. Enable **Send translated** to see
   outgoing messages translated before they are sent.
5. No account, key or payment is required for the default configuration.

## Notes before submitting

- Bump `version` in `extension/manifest.json` and `package.json`, update
  `CHANGELOG.md`, tag `v<version>` and let the release workflow build the ZIP.
- Chrome Web Store requires a ZIP whose root contains `manifest.json`; the
  release asset already has that layout.
- Keep the listing language set to English and add Spanish as an additional
  locale with `README.es.md` content translated.
