# Privacy

TwoStrangers Auto-Translate has no server, no analytics, no accounts and no
telemetry. Everything runs inside your browser.

## What leaves your browser

Only the text that has to be translated, and only to the provider you have
selected:

| Engine | Destination | When |
| --- | --- | --- |
| Google (default) | `translate.googleapis.com` | Each incoming bubble that needs translating, and each outgoing message if translated sending is on |
| Google clients5 | `clients5.google.com` | Only if the first endpoint fails |
| MyMemory | `api.mymemory.translated.net` | Only if both Google endpoints fail |
| Mozhi | the instance URL you configure | Only if enabled and configured |
| DeepL | `api.deepl.com` / `api-free.deepl.com` | Only if you add a key |
| LibreTranslate / Lingva | the URL you configure | Only if you configure it |
| Cloud LLM API | the API you pick (OpenAI, Anthropic, Gemini, DeepSeek, Mistral, Groq, xAI, Together, OpenRouter, Cerebras, OpenCode Zen / Go or a custom URL) | Only if enabled and configured |
| Local LLM runtime | `localhost` (Ollama, LM Studio, llama.cpp, vLLM, LocalAI, Jan) | Only if enabled; text does not leave your machine |

No message text is ever sent to the extension author or to any other service.

## What stays local

- Settings, provider order and API keys live in `chrome.storage.sync`. Chrome
  syncs them with your own Google account; the extension never uploads them
  anywhere else.
- The conversation transcript is generated on your disk only when you press
  **Save conversation (.md)**.
- With the **Chrome on-device** engine, translation happens locally and no text
  leaves the browser (Chrome downloads the language pack once).

## Permissions

- `storage` — save your settings.
- `https://twostrangers.pages.dev/*` — read the chat bubbles and send your
  translated messages.
- The translation endpoints listed above — required for the default engines.
- `optional_host_permissions` — requested one domain at a time, only when you
  configure a self-hosted provider, a cloud LLM API or a local runtime. Nothing
  else is granted by default. Local runtimes use `http://localhost`. Pressing
  **Refresh** in the model field requests that origin before reading the model
  catalogue.

## Model catalogues

When you press **Refresh**, the extension sends the stored API key to the
selected provider's `/models` endpoint to read the list of available models.
That response is cached in `chrome.storage.local` on your device. Nothing is
sent to the extension author. Models can always be typed by hand instead.

## Third parties

When you use a public provider, that provider receives the text being
translated and is subject to its own privacy policy (Google, MyMemory, DeepL,
or your own server). If that matters for a conversation, switch to the
on-device engine or a self-hosted provider.

## Contact

Open an issue at
<https://github.com/iseaprojects/twostrangers-auto-translate/issues>.
