<div align="center">

<img src="extension/icons/128.png" width="84" height="84" alt="Icono de TwoStrangers Auto-Translate" />

<h1>TwoStrangers Auto-Translate</h1>

<p><strong>Habla con cualquiera. Lee en tu idioma.</strong><br />
Traducción bidireccional en tiempo real para el chat de <a href="https://twostrangers.pages.dev/chat">TwoStrangers</a>.</p>

<p>
  <a href="https://github.com/iseaprojects/twostrangers-auto-translate/releases/latest"><img src="https://img.shields.io/github/v/release/iseaprojects/twostrangers-auto-translate?style=for-the-badge&amp;labelColor=3b2b21&amp;color=f6c445" alt="Última versión" /></a>
  <a href="https://github.com/iseaprojects/twostrangers-auto-translate/actions/workflows/tests.yml"><img src="https://img.shields.io/github/actions/workflow/status/iseaprojects/twostrangers-auto-translate/tests.yml?branch=main&amp;style=for-the-badge&amp;label=tests&amp;labelColor=3b2b21&amp;color=6ac36a" alt="Tests" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/iseaprojects/twostrangers-auto-translate?style=for-the-badge&amp;labelColor=3b2b21&amp;color=6ac36a" alt="Licencia MIT" /></a>
  <img src="https://img.shields.io/badge/Manifest-V3-f6c445?style=for-the-badge&amp;labelColor=3b2b21" alt="Manifest V3" />
</p>

<p><a href="README.md">Read in English →</a> · <a href="#instalar">Instalar</a> · <a href="#funciones">Funciones</a> · <a href="#capturas">Capturas</a> · <a href="#desarrollo">Desarrollo</a></p>

</div>

<img src="docs/store/marquee-1400x560-es.jpg" alt="TwoStrangers Auto-Translate: habla con cualquiera, lee en tu idioma" width="100%" />

TwoStrangers te empareja con un desconocido y te deja en un chat sin idioma en común. Esta extensión arregla el chat: **sus mensajes te llegan en tu idioma y los tuyos salen en el suyo**, y el par de idiomas se detecta mientras habláis.

**Nueve proveedores · LLM en la nube y en local · motor local · detección del idioma del otro · exportación de la conversación · interfaz en inglés y español · sin backend.**

## Funciones

| Función | Qué hace |
| --- | --- |
| 🌍 **Traducir recibidos** | Cada burbuja del otro se sustituye por la traducción, en el sitio. El original queda en el tooltip y, si quieres, encima del texto. |
| ✍️ **Enviar traducido** | Envuelve `WebSocket.prototype.send` y manda tu mensaje ya traducido al idioma del otro. Tú sigues viendo exactamente lo que escribiste. |
| 🧭 **Detectar el idioma del otro** | Aprende de lo que escribe (70% de los últimos 8 mensajes, mínimo 3) y cambia *El otro habla* solo, con un aviso. Se reinicia al llegar un desconocido nuevo. |
| 👀 **Ver lo enviado** | Bajo tus propias burbujas, en pequeño: el texto exacto que recibe la otra persona. |
| 🔁 **Estado por burbuja** | Puntos animados mientras traduce, botón **Reintentar** si falla toda la cadena y reintento automático al volver la conexión. |
| 🔌 **Nueve proveedores** | Google (dos endpoints), MyMemory, Mozhi, DeepL, LibreTranslate, Lingva, cualquier API LLM en la nube y cualquier runtime local. Se ordenan, activan y prueban desde las opciones. |
| 💻 **Motor local** | La Translator API de Chrome mantiene el texto en el navegador. El panel muestra el porcentaje de descarga del paquete de idioma. |
| ⌨️ **Atajos de teclado** | `Alt+T` traducción, `Alt+Shift+T` envío traducido, `Alt+Shift+O` texto original. |
| 💾 **Exportar conversación** | **Guardar conversación (.md)** escribe cada mensaje con su traducción y el texto que se envió. |
| 🌐 **Interfaz localizada** | Inglés y español, siguiendo el idioma del navegador. Añadir otro idioma es un archivo JSON. |

## Capturas

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/chat.png" width="100%" alt="Chat traducido en el sitio con el panel abierto" /><br /><sub>Su inglés te llega en español, traducido en el sitio.</sub></td>
    <td align="center" width="50%"><img src="docs/original.png" width="100%" alt="Texto original encima de cada traducción" /><br /><sub><b>Mostrar original</b> pone el texto de origen encima de cada traducción.</sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="docs/store/03-retry.jpg" width="100%" alt="Burbujas fallidas con botón de reintento" /><br /><sub>Una burbuja que agotó la cadena conserva su botón <b>Reintentar</b>.</sub></td>
    <td align="center" width="50%"><img src="docs/store/01-chat-es.jpg" width="100%" alt="Interfaz en español" /><br /><sub>Toda la interfaz sigue el idioma de tu navegador.</sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="docs/store/02-providers.jpg" width="100%" alt="Orden y configuración de proveedores" /><br /><sub>Ordena, desactiva y configura los nueve proveedores.</sub></td>
    <td align="center" width="50%"><img src="docs/store/04-diagnostics.jpg" width="100%" alt="Diagnóstico de proveedores con latencia" /><br /><sub><b>Probar proveedores</b> muestra resultado y latencia de cada uno.</sub></td>
  </tr>
</table>

## Instalar

### Desde un release (recomendado)

1. Descarga `twostrangers-auto-translate-<versión>.zip` desde [Releases](https://github.com/iseaprojects/twostrangers-auto-translate/releases/latest).
2. Descomprímelo en una carpeta que vayas a conservar — Chrome lee los archivos del disco.
3. Abre `chrome://extensions`, activa **Modo de desarrollador**, pulsa **Cargar descomprimida** y elige esa carpeta.
4. Entra en <https://twostrangers.pages.dev/chat>. Verás un botón **ES** en la esquina inferior derecha.

Funciona en cualquier navegador Chromium (Chrome 120+, Edge, Brave, Opera).

> [!NOTE]
> Firefox no está soportado: la extensión depende de content scripts con `world: "MAIN"` de Manifest V3.

### Desde el código

```bash
git clone https://github.com/iseaprojects/twostrangers-auto-translate.git
```

Después carga la carpeta `extension/` como extensión descomprimida.

> [!TIP]
> El panel sigue el idioma de tu navegador y elige el idioma de destino que corresponda. **Enviar traducido** viene desactivado porque cambia lo que lee la otra persona.

## Uso

El botón **ES** (muestra el código de tu idioma) abre el panel:

- **Mi idioma** — lo que quieres leer.
- **El otro habla** — el idioma al que se traducen tus mensajes. Con *Detectar idioma* activo, cambia solo.
- **Motor** — *Google* (nube, instantáneo) o *Chrome local* (privado, requiere descargar una vez el paquete de idioma).
- **Guardar conversación (.md)** — exporta el chat con originales, traducciones y texto enviado.
- **Reintentar fallidos** solo aparece cuando una burbuja agotó la cadena.

Todo está replicado en el popup de la barra. El orden de proveedores, las claves y el diagnóstico están en **Proveedores y respaldos**.

## Proveedores

La traducción pasa por una cadena: se prueba cada proveedor en orden hasta que uno responde, con un límite total de 16 s, 8 s por petición, ritmo controlado y caché LRU. Un proveedor caído nunca bloquea un mensaje.

| Proveedor | Tipo | Configuración |
| --- | --- | --- |
| Google (`translate_a/single`) | Público | — |
| Google (clients5) | Público | — |
| DeepL | Clave API | Clave gratuita (termina en `:fx`) o de pago |
| MyMemory | Público | Cuota diaria por IP |
| Mozhi | Público | URL de instancia |
| LibreTranslate | Autoalojado | URL + clave opcional |
| Lingva | Autoalojado | URL de instancia |
| LLM API | Clave de API en la nube | API predefinida + modelo (catálogo en vivo) |
| LLM (local) | Runtime local | Runtime predefinido + modelo, sin clave |

El soporte de LLM está partido en dos. **LLM API** habla con servicios alojados — OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral, Groq, xAI, Together, OpenRouter, Cerebras y OpenCode Zen — mediante tres protocolos: compatible con OpenAI, Anthropic Messages y Gemini. **LLM (local)** cubre Ollama, LM Studio, llama.cpp, vLLM, LocalAI y Jan. Cada entrada acepta además una URL base propia, el protocolo se puede cambiar para pasarelas autoalojadas y la clave es opcional cuando el endpoint no la necesita.

Los modelos no están escritos a mano. **Actualizar** pide al endpoint su propio catálogo `/models` (con la clave guardada) y rellena las sugerencias; el campo sigue siendo texto libre, así que un id que la API todavía no anuncia también se puede escribir. El catálogo se guarda por endpoint en `chrome.storage.local`. Las APIs en la nube necesitan permiso `https://…` y los runtimes locales `http://…`; ambos se piden origen a origen al pulsar **Actualizar** o **Permitir**.

> [!NOTE]
> OpenCode Go no es un preset a propósito: se vende como plan para agentes de programación, exige la cabecera `x-opencode-session` y sus términos restringen otro tipo de tráfico. OpenCode Zen (pago por uso) es el preset soportado.

**Probar proveedores** lanza una traducción de muestra contra cada proveedor configurado y muestra resultado y latencia: la forma más rápida de ver qué instancias públicas siguen vivas hoy.

## Cómo funciona

- **Recibidos** — un `MutationObserver` vigila `.chat .messages`. Cada `div.msg.msg--them` se traduce en el sitio: el nodo de texto original se mueve a `span.tsx-orig` y la traducción se añade como `span.tsx-tr`, así Svelte conserva su nodo. `data-tsx-state` hace idempotente todo el proceso.
- **Enviados** — `page-hook.js` corre en el mundo MAIN de la página, envuelve `WebSocket.prototype.send` y serializa los mensajes de chat (`{t:"msg",m}`) por socket para que salgan en el orden en que se escribieron. Si la traducción tarda más de 6 s, se envía el original.
- **Detección de idioma** — los proveedores devuelven el idioma detectado; la coincidencia sostenida en los últimos mensajes actualiza el idioma del otro.
- **Localización** — `_locales/en` y `_locales/es`; `chrome.i18n` se usa en el content script, las opciones, el popup y el service worker. Los fallos de proveedor viajan como códigos para que el mundo MAIN no necesite i18n.
- **Privacidad** — ver [PRIVACY.md](PRIVACY.md). Sin analíticas ni backend.

## Desarrollo

Requisitos: Node 20+ y un navegador Chromium. La extensión no tiene dependencias ni paso de compilación.

| Script | Qué ejecuta |
| --- | --- |
| `npm test` | page hook, adaptadores de proveedores y catálogos de idioma |
| `npm run test:e2e` | Chromium real con la extensión cargada |
| `npm run shots` | capturas del README (`TSX_LOCALE=es-ES` para español) |
| `npm run states` | estado de error y recuperación automática sin conexión |
| `npm run store:shots` | capturas para la Chrome Web Store (1280×800) |
| `npm run store:art` | promo 440×280 y marquee 1400×560 |
| `npm run package` | `dist/twostrangers-auto-translate-<versión>.zip` |

`test:e2e` y los scripts visuales necesitan `playwright-core`:

```bash
npm install --no-save playwright-core
node test/e2e.js
```

Abren un Chromium con la extensión descomprimida y simulan el DOM del chat sobre el sitio real. La batería cubre traducción en ambos sentidos, cambio de idioma, restauración de originales, detección del idioma del otro, anotación del texto enviado, reintento por burbuja con la cadena agotada, la página de los nueve proveedores, los controles de preset y catálogo de modelos, copia de seguridad de ajustes, exportación de la conversación, la ruta de los atajos y errores de página.

El texto de la ficha de la Chrome Web Store, la justificación de permisos, las capturas y el arte promocional están en [STORE.md](STORE.md).

```
extension/
  manifest.json          MV3, default_locale, comandos, dos content scripts
  _locales/{en,es}/      cadenas de interfaz
  src/i18n.js            helper de chrome.i18n (+ aplicador de DOM)
  src/providers.js       registro de proveedores, adaptadores puros
  src/background.js      service worker: cadena, caché, ritmo, comandos
  src/content.js         observer, traducción de burbujas, panel
  src/page-hook.js       mundo MAIN: parche de WebSocket, motor local
  src/options.*          orden, configuración, diagnóstico, copia
  src/popup.*            popup de la barra
  icons/                 iconos PNG (generados por tools/make-icons.js)
test/                    suites unitarias, de proveedores, e2e y visuales
tools/                   iconos, empaquetador ZIP, chequeo i18n, arte de tienda
```

### Añadir un idioma

Copia `extension/_locales/en/messages.json` a `extension/_locales/<código>/messages.json`, traduce los valores y añade el idioma a la lista `LANGS` de `src/content.js` y `src/popup.js` si aún no está. `npm run test:i18n` falla si falta o sobra alguna clave.

## Limitaciones

- El endpoint de Google es público pero no oficial; ráfagas fuertes pueden devolver `429`. La cadena y el ritmo lo manejan, y las opciones muestran qué proveedor está vivo.
- Las instancias públicas de terceros (Mozhi, servidores Lingva públicos) las mantienen voluntarios y pueden desaparecer sin avisar.
- El envío traducido es opcional porque cambia lo que lee la otra persona.
- Solo se traducen los mensajes, no los botones del sitio.
- El motor local necesita Chrome 138+ y descarga un paquete de idioma por par.

## Contribuir

Las issues y los pull requests son bienvenidos. Ejecuta `npm test` antes de abrir un PR; la suite e2e necesita un Chromium y alrededor de un minuto.

## Licencia

MIT — ver [LICENSE](LICENSE).

No está afiliada a TwoStrangers. Si una conversación importa, avisa a la otra persona de que hay un motor de traducción en medio.

<div align="center">
<sub><a href="https://github.com/iseaprojects/twostrangers-auto-translate/issues">Reportar un problema</a> · <a href="https://github.com/iseaprojects/twostrangers-auto-translate/releases">Releases</a> · <a href="README.md">English</a></sub>
</div>
