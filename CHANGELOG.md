# Changelog

## 1.3.0

LLM release.

- **Cloud LLMs and local runtimes are separate** — the chain now has two LLM
  entries. `LLM API` covers hosted services, `LLM (local)` covers runtimes on
  your machine, and each keeps its own preset, model and key.
- **Multiple API presets** — OpenAI, Anthropic, Google Gemini, DeepSeek,
  Mistral, Groq, xAI, Together AI, OpenRouter, Cerebras, OpenCode Zen and
  OpenCode Go, plus a custom endpoint. Three wire protocols are implemented
  (OpenAI-compatible, Anthropic Messages, Gemini), and the protocol can be
  switched for self-hosted gateways. The Go preset sends the required
  `x-opencode-session` header with a stable per-install id.
- **Local runtimes** — Ollama, LM Studio, llama.cpp, vLLM, LocalAI and Jan, all
  keyless by default.
- **Live model catalogues** — `Refresh` reads each API's own `/models` endpoint
  with the stored key and fills a datalist. Models are not hardcoded, the field
  stays free text, and results are cached per endpoint in
  `chrome.storage.local`. The options page also links to each provider's model
  catalogue.
- **Migration** — the single LLM configuration from 1.2 is kept: local hosts
  move to `LLM (local)`, remote ones become a custom cloud API, and full
  endpoint URLs are trimmed back to their base.
- **Permissions** — `http://*/*` is now available as an optional host
  permission so local runtimes can be called; each origin is still requested on
  demand.
- **Tests and docs** — 24 provider unit checks, 46 end-to-end checks, updated
  README (English and Spanish), store copy and privacy notes.

## 1.2.0

International release.

- **Localized UI** — English and Spanish via `_locales`, following the browser
  language. Provider failures travel as codes so the MAIN-world hook needs no
  i18n. New target language defaults to the browser language on first run.
- **Eight-provider chain** — Google (two endpoints), MyMemory, Mozhi, DeepL,
  LibreTranslate, Lingva and any OpenAI-compatible LLM, with configurable
  order, per-provider toggles, host permissions on demand and a diagnostics
  page that tests every configured provider with latency.
- **Settings backup** — export and import settings, keys and provider order as
  JSON.
- **Keyboard shortcuts** — `Alt+T`, `Alt+Shift+T`, `Alt+Shift+O`; the same
  handler backs the panel, the popup and the commands.
- **Local engine progress** — the panel shows the language-pack download
  percentage reported by Chrome's Translator API.
- **Conversation export** — save the chat as Markdown with originals,
  translations and the text actually sent.
- **Automatic recovery** — bubbles that exhausted the chain retry themselves
  when the browser comes back online, and **Retry failed** retries all of them.
- **Packaging and CI** — dependency-free ZIP builder, GitHub Actions for tests
  and tagged releases.

## 1.1.0

- Peer-language detection from incoming messages, with a toast and a per-chat
  reset.
- Annotation under your own bubbles with the exact text the other person
  receives.
- Per-bubble state: pending dots, retry button and provider tooltip.

## 1.0.0

- First working version: incoming translation, optional outgoing translation,
  floating panel, popup, Google / clients5 / MyMemory fallbacks and the
  Chrome on-device engine.
