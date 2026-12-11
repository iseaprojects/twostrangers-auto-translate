# TwoStrangers Auto-Translate

[English](README.md) · **Español**

Extensión de Chrome/Edge que traduce el chat de
[twostrangers.pages.dev](https://twostrangers.pages.dev) en tiempo real: lo que
recibes en tu idioma y lo que escribes en el idioma del desconocido, que además
detecta sola.

Ocho proveedores de traducción en cadena configurable, motor local on-device,
estado por burbuja, atajos de teclado y exportación de la conversación en
Markdown. Sin cuenta, sin servidor propio y sin build.

![Chat con el panel de traducción](docs/chat-es.png)

## Funciones

| Función | Qué hace |
| --- | --- |
| Traducir recibidos | Cada burbuja del otro se sustituye por la traducción. El original queda en el tooltip y, si quieres, encima del texto. |
| Enviar traducido | Envuelve `WebSocket.prototype.send` y manda tu mensaje ya traducido al idioma del otro. Tú sigues viendo lo que escribiste. |
| Detectar el idioma del otro | Aprende de lo que escribe (70% de los últimos 8 mensajes, mínimo 3) y cambia *El otro habla* solo, con un aviso. Se reinicia al llegar un desconocido nuevo. |
| Ver lo enviado | Bajo tus propias burbujas, en pequeño: el texto exacto que recibe la otra persona. |
| Estado por burbuja | Puntos animados mientras traduce, botón **Reintentar** si fallan todos los proveedores y reintento automático al volver la conexión. |
| Ocho proveedores | Google (dos endpoints), MyMemory, Mozhi, DeepL, LibreTranslate, Lingva y cualquier LLM compatible con OpenAI. Se ordenan, activan y prueban desde las opciones. |
| Motor local | La Translator API de Chrome mantiene el texto en el navegador. El panel muestra el porcentaje de descarga del paquete de idioma. |
| Atajos de teclado | `Alt+T` traducción, `Alt+Shift+T` envío traducido, `Alt+Shift+O` texto original. |
| Guardar conversación | **Guardar conversación (.md)** escribe cada mensaje con su traducción y el texto que se envió. |
| Interfaz localizada | Inglés y español, siguiendo el idioma del navegador. Añadir otro idioma es un archivo JSON. |

## Instalar

### Desde un release (recomendado)

1. Descarga `twostrangers-auto-translate-<versión>.zip` desde
   [Releases](https://github.com/iseaprojects/twostrangers-auto-translate/releases).
2. Descomprímelo en una carpeta que vayas a conservar (Chrome lee los archivos
   del disco).
3. Abre `chrome://extensions`, activa **Modo de desarrollador**, pulsa **Cargar
   descomprimida** y elige esa carpeta.
4. Entra en <https://twostrangers.pages.dev/chat>. Verás un botón **ES** en la
   esquina inferior derecha.

Funciona en cualquier navegador Chromium (Chrome 120+, Edge, Brave, Opera).
Firefox no está soportado: la extensión depende de content scripts con
`world: "MAIN"` de Manifest V3.

### Desde el código

```bash
git clone https://github.com/iseaprojects/twostrangers-auto-translate.git
```

Después carga la carpeta `extension/` como extensión descomprimida.

### Al terminar

El panel sigue el idioma del navegador y elige el idioma de destino que
corresponda. Revisa los toggles una vez: **Traducir recibidos** está activo y
**Enviar traducido** viene desactivado porque cambia lo que lee la otra persona.

## Uso

El botón **ES** (muestra el código de tu idioma) abre el panel:

- **Mi idioma** — lo que quieres leer.
- **El otro habla** — el idioma al que se traducen tus mensajes. Con *Detectar
  idioma* activo, cambia solo.
- **Motor** — *Google* (nube, instantáneo) o *Chrome local* (privado, requiere
  descargar una vez el paquete de idioma).
- **Guardar conversación (.md)** — exporta el chat con originales, traducciones
  y texto enviado.
- **Reintentar fallidos** solo aparece cuando una burbuja agotó la cadena.

Todo está replicado en el popup de la barra. El orden de proveedores, las claves
y el diagnóstico están en **Proveedores y respaldos**.

### Proveedores

La traducción pasa por una cadena: se prueba cada proveedor en orden hasta que
uno responde, con un límite total de 16 s, 8 s por petición, ritmo controlado y
caché LRU. Un proveedor caído nunca bloquea un mensaje.

| Proveedor | Tipo | Configuración |
| --- | --- | --- |
| Google (`translate_a/single`) | Público | — |
| Google (clients5) | Público | — |
| DeepL | Clave API | Clave gratuita (termina en `:fx`) o de pago |
| MyMemory | Público | Cuota diaria por IP |
| Mozhi | Público | URL de instancia |
| LibreTranslate | Autoalojado | URL + clave opcional |
| Lingva | Autoalojado | URL de instancia |
| LLM (compatible con OpenAI) | Autoalojado | Endpoint + modelo + clave opcional |

El último cubre Ollama y LM Studio en local
(`http://localhost:11434/v1/chat/completions`), además de OpenRouter u OpenAI.
Los endpoints propios piden permiso de host uno a uno, así que la extensión
nunca tiene acceso a todos los sitios.

![Proveedores y diagnóstico](docs/providers-es.png)

**Probar proveedores** lanza una traducción de muestra contra cada proveedor
configurado y muestra resultado y latencia: la forma más rápida de ver qué
instancias públicas siguen vivas hoy.

## Cómo funciona

- **Recibidos** — un `MutationObserver` vigila `.chat .messages`. Cada
  `div.msg.msg--them` se traduce en el sitio: el nodo de texto original se mueve
  a `span.tsx-orig` y la traducción se añade como `span.tsx-tr`, así Svelte
  conserva su nodo. `data-tsx-state` hace idempotente todo el proceso.
- **Enviados** — `page-hook.js` corre en el mundo MAIN de la página, envuelve
  `WebSocket.prototype.send` y serializa los mensajes de chat (`{t:"msg",m}`)
  por socket para que salgan en el orden en que se escribieron. Si la
  traducción tarda más de 6 s, se envía el original.
- **Detección de idioma** — los proveedores devuelven el idioma detectado; la
  coincidencia sostenida en los últimos mensajes actualiza el idioma del otro.
- **Localización** — `_locales/en` y `_locales/es`; `chrome.i18n` se usa en el
  content script, las opciones, el popup y el service worker. Los fallos de
  proveedor viajan como códigos para que el mundo MAIN no necesite i18n.
- **Privacidad** — ver [PRIVACY.md](PRIVACY.md). Sin analíticas ni backend.

## Desarrollo

Requisitos: Node 20+ y un navegador Chromium. La extensión no tiene
dependencias ni paso de compilación.

```bash
npm run test:unit       # page-hook en un sandbox vm (sin navegador)
npm run test:providers  # adaptadores con fetch simulado
npm run test:i18n       # catálogos de idioma vs. cadenas usadas
npm run test:e2e        # Chromium real con la extensión cargada
npm run shots           # capturas (TSX_LOCALE=es-ES para español)
npm run states          # estado de error y recuperación sin conexión
npm run store:shots     # capturas para la Chrome Web Store (1280x800)
npm run store:art       # promo 440x280 y marquee 1400x560
npm run package         # dist/twostrangers-auto-translate-<versión>.zip
```

`test:e2e` y los scripts visuales necesitan `playwright-core`:

```bash
npm install --no-save playwright-core
node test/e2e.js
```

Abren un Chromium con la extensión descomprimida y simulan el DOM del chat sobre
el sitio real. La batería cubre traducción en ambos sentidos, cambio de idioma,
restauración de originales, detección del idioma del otro, anotación del texto
enviado, reintento por burbuja con la cadena agotada, copia de seguridad de
ajustes, exportación de la conversación, la ruta de los atajos y errores de
página.

El texto de la ficha de la Chrome Web Store, la justificación de permisos, las
capturas y el arte promocional están en [STORE.md](STORE.md).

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
tools/                   generador de iconos, empaquetador ZIP, chequeo i18n
```

### Añadir un idioma

Copia `extension/_locales/en/messages.json` a
`extension/_locales/<código>/messages.json`, traduce los valores y añade el
idioma a la lista `LANGS` de `src/content.js` y `src/popup.js` si aún no está.
`npm run test:i18n` falla si falta o sobra alguna clave.

## Limitaciones

- El endpoint de Google es público pero no oficial; ráfagas fuertes pueden
  devolver `429`. La cadena y el ritmo lo manejan, y las opciones muestran qué
  proveedor está vivo.
- Las instancias públicas de terceros (Mozhi, servidores Lingva públicos) las
  mantienen voluntarios y pueden desaparecer sin avisar.
- El envío traducido es opcional porque cambia lo que lee la otra persona.
- Solo se traducen los mensajes, no los botones del sitio.
- El motor local necesita Chrome 138+ y descarga un paquete de idioma por par.

## Licencia

MIT — ver [LICENSE](LICENSE).

No está afiliada a TwoStrangers. Úsala con gente que sepa que está hablando con
un motor de traducción cuando la conversación importe.
