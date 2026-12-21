# acd: auto-canonical-detection

Mapa canónico de un PDF: de un punto del PDF a su **referencia canónica**
(«II d. 3 q. 1 n. 29», «327a», «1094a1»), igual que un lector traduce la hoja del
PDF a la página impresa.

Se hizo para [Organon](https://github.com/La-Borbolla-Editorial/organon), pero
no depende de él ni de ningún lector de PDF.

## Ideas

- **Esquema**: cómo se cita una obra. Es una jerarquía de niveles (libro >
  distinción > cuestión > número), cada uno con sus valores (arábigos, romanos,
  una lista como `a–e`, o texto libre), su rótulo (`d.`, `n.`) y su regla de
  reinicio.
- **Ancla**: «desde este punto del PDF (hoja, altura) rige este valor». Solo
  dice lo que cambia; lo demás se hereda del ancla anterior. Si cambia un nivel
  superior, los inferiores se reinician según `resetOn`.
- **Vaciar un nivel**: un valor vacío en el ancla (al escribir, «—»)
  quita ese nivel desde ahí: en la *Crítica de la razón pura*, «A —» en un
  pasaje que solo está en B.
- **Fin del texto**: un ancla con `stop: true` dice «desde aquí no rige nada»
  (notas, índices) hasta el ancla siguiente.
- **Interpolación**: los niveles con `interpolate` (líneas de Bekker o de
  Burnet) se calculan entre dos anclas por la altura.
- **Cita**: de una selección (inicio y fin) a una cita en **partes
  estructuradas** (`RefPart[]`), más un texto por omisión: `n. 29–31`,
  `327e–328a`.

El mapa es JSON (`format: "acd/0.1"`) y se guarda aparte del PDF, identificado
por su hash.

## Marcado

1. **Manual asistido.** `suggestAt(mapa, esquema, posición)` propone el valor
   siguiente (n. 29 → n. 30; 327e → 328a) y la alternativa de subir el nivel
   superior (q. 1 n. 29 → q. 2 n. 30).
2. **Detección.** `detect(mapa, esquema, hojas, fragmentos)` busca las marcas
   del esquema en el margen, entre corchetes dentro del texto y entre
   paréntesis o corchetes al principio de línea («(29) Ad primum…»). Los
   esquemas pueden pedir además marcas entre paréntesis a media línea
   («(1094a5)», en Bekker y Stephanus) o sueltas al principio del párrafo
   («29. Ad primum», «§ 3»; un número solo necesita punto, y en letra menor,
   la de las notas, no cuenta). Ignora cabeceras y pies, corrige errores
   típicos del OCR («(I)», «(4!)», «( IE8)») y comprueba que la secuencia
   crezca: lo que la rompe, repite otra marca o contradice un ancla manual
   queda como `suspicious`, con una `correction` cuando el hueco la deja clara
   (entre n. 7 y n. 9, n. 8). Ninguna propuesta entra al mapa hasta que se
   acepta (`acceptCandidates`).

   También reconoce **encabezados** que abren una división («[Question 2»,
   «QUAESTIO II», «Distinctio 4»): líneas cortas, con letra más grande o
   centradas, que empiezan con un patrón del esquema (`headings`). Si el número
   no se lee, toma el siguiente al vigente, con menos confianza.

   **Solo busca dentro del texto**: si el mapa tiene anclas, desde la primera
   (así se salta un estudio introductorio que cita pasajes) y nunca después de
   un ancla de fin. Una marca aislada a más de 20 hojas de la anterior queda
   sospechosa, salvo que la sigan otras cercanas: entonces el texto sigue tras
   un hueco (láminas, hojas sin OCR).

   Con la traducción de Spade de *Ordinatio* II d. 3 p. 1 (55 hojas, 212
   párrafos) detecta 205 de los 208 que tiene el PDF; los otros 3 quedan
   sospechosos con la corrección correcta. Detecta además los cinco cambios de
   cuestión. Con una *República* en castellano (667 hojas), marcando solo el
   comienzo del texto, detecta todas las páginas Stephanus y los diez libros,
   sin una sola sospechosa en el estudio introductorio.

### Cómo lee la hoja

La detección no se fía de cómo viene partido el texto: rehace las líneas y
sus tramos a partir de la geometría (`layoutPages`). Así funciona igual con
PDFs que dan una línea por fragmento, con los escaneados con OCR que dan cada
palabra o cada letra por separado, y con números del margen pegados a la
línea. Reconoce hojas a **dos columnas** (las anclas llevan `column`, y se lee
la izquierda antes que la derecha) y toma los márgenes de una hoja vecina
cuando una hoja tiene poco texto. Una marca del margen junto a la primera
línea cuenta aunque caiga en la franja de la cabecera.

### Cuando no sale nada

`detectWithReport` devuelve, además de las propuestas, un informe con lo que
encontró y, si no hay ninguna segura, la causa probable y un mensaje para
mostrar tal cual: el PDF no tiene texto (escaneado sin OCR), no hay marcas de
ese esquema (y con cuál otro sí las hay: `otherSchemes`), todas las marcas
quedan fuera del texto marcado, o ninguna sigue una secuencia creíble.
`guessScheme(esquemas, hojas, fragmentos)` ordena los esquemas por las marcas
que encuentra cada uno.

`prepareText(hojas, fragmentos)` analiza las hojas una sola vez; `detect`,
`detectWithReport` y `guessScheme` aceptan el resultado en su lugar, para
volver a detectar sin rehacer el análisis.

### Lo marcado a mano manda

Un ancla a mano en la misma línea que una detectada, sobre el mismo nivel, la
tapa: `refAt`, `cite` y `detect` no ven la detectada, y `acceptCandidates` no
añade las propuestas que tapa. `markStart` y `markEnd` marcan el comienzo y el
fin del texto; `clearDetected` quita lo detectado para volver a empezar desde
lo marcado a mano.

### pdf.js

`fromPdfjs(hoja, page.view, items, viewport)` convierte lo que devuelve
`page.getTextContent()` a los fragmentos que espera `detect`. Pásale el
viewport a escala 1 (`page.getViewport({ scale: 1 })`): sin él, las hojas
giradas (/Rotate, frecuentes en escaneos) no se leen bien.

## Visor de prueba

Publicado en <https://la-borbolla-editorial.github.io/acd/> (se actualiza con
cada push a `main`). El PDF no sale de tu navegador.

```bash
npm run demo
```

Abre <http://localhost:5181>. Arrastra un PDF, o pásalo por la URL:
`?pdf=/@fs/<ruta absoluta al PDF>`. En el visor:

- **Detectar** propone anclas en el margen de cada hoja: verdes las seguras,
  naranjas las sospechosas (con su corrección, si la hay). Un clic en una para
  aceptarla, corregirla o descartarla; **Aceptar las seguras** acepta de una vez
  las de confianza alta.
- **Marcar** (tecla M): clic a la altura donde empieza un lugar; el campo trae
  el valor siguiente y se escribe como se cita («n. 30», «II d. 3 q. 2»,
  «328a»).
- Al **seleccionar texto** aparece su cita abajo; al pasar el ratón, lo que
  rige en ese punto.
- El mapa se guarda en el navegador, asociado al PDF, y se puede descargar o
  cargar como JSON.

`parseRef(esquema, texto)` es lo que lee lo que se escribe a mano.

## Ejemplo

```ts
import { addAnchor, cite, createMap, ordinatio } from 'acd'

let mapa = createMap([ordinatio])
mapa = addAnchor(mapa, { scheme: 'ordinatio', page: 37, y: 0.18, set: { liber: 'II', dist: '3', q: '1', n: '29' }, origin: 'manual' })
mapa = addAnchor(mapa, { scheme: 'ordinatio', page: 38, y: 0.42, set: { n: '30' }, origin: 'manual' })

cite(mapa, 'ordinatio', { page: 37, y: 0.5 }, { page: 38, y: 0.6 })?.text // «II d. 3 q. 1 n. 29–30»
```

## Esquemas incluidos

| Esquema | Obras | Cita |
| --- | --- | --- |
| `ordinatio` | Escoto, *Ordinatio* (ed. Vaticana) | «II d. 3 p. 1 q. 1 n. 29» |
| `sententiae` | Comentarios a las *Sentencias* de Pedro Lombardo | «II d. 3 q. 1 a. 2 ad 3», «I d. 17 q. un. a. 1 co.» |
| `summa` | Tomás de Aquino, *Summa theologiae* | «I-II q. 90 a. 4 ad 2», «II-II q. 23 a. 1 s.c. 1» |
| `stephanus` | Platón | «327a», «327a3», «II, 368a» |
| `bekker` | Aristóteles | «1094a1», «IV 2, 1003a33» |
| `kant-krv` | Kant, *Crítica de la razón pura*, ediciones A y B | «A 51/B 75», «B 129» |
| `kant-aa` | Kant, edición de la Academia | «AA 4:421», «AA 4:421.12» |
| `paragraphs` | Parágrafos | «§ 43» |

Los encabezados de libro, distinción, cuestión, artículo o capítulo se
reconocen también con el número en romanos o en palabras («Libro segundo»,
«Quaestio unica», «Chapter Four»).

**Escolásticos.** `sententiae` y `summa` llegan hasta el lugar dentro del
artículo: argumentos (`arg. 1`), *sed contra* (`s.c. 1`), respuesta (`co.`) y
respuestas a los argumentos (`ad 1`). Se detectan por las frases que abren
cada parte, al principio de una línea y con mayúscula: «Videtur quod»,
«Praeterea» (el argumento siguiente), «Sed contra», «Respondeo dicendum», «Ad
primum»; en inglés, «Objection 1», «On the contrary», «I answer that», «Reply
to Objection 1»; en castellano, «Parece que», «En cambio», «Respondo», «A la
primera hay que decir». En la *Summa*, «Ad secundum sic proceditur» abre el
artículo 2. «q. un.» y «a. un.» son valores especiales (`special`) que cuentan
como la 1. `sententiae` sigue el orden de Tomás (cuestión > artículo >
cuestiúncula); Buenaventura, que pone el artículo antes que la cuestión,
necesita su propio esquema.

**Kant.** En `kant-krv` las páginas A y B corren por separado: un ancla puede
fijar una, la otra o las dos, y se detectan en el margen o entre corchetes
(«A 51», «B 75», «A 52/B 76», «[B 77]»). Donde el texto es solo de una edición
(la deducción de B, los paralogismos de A), se vacía la otra con «A —» o «B —».
En `kant-aa` el tomo se fija a mano al principio y las páginas se detectan al
margen («421», «4:421») o entre corchetes («[AA 423]»); las líneas no se
detectan (los números de línea del margen se confundirían con páginas).

Los esquemas son **datos, no código**: cada uno es un JSON en `src/schemes/`
con `id`, `name`, `version` y `description`, y el paquete los exporta también
como archivos (`acd/schemes/stephanus.json`). Uno propio, o uno descargado, se
lee con `loadScheme(json)`, que explica en castellano lo que esté mal
(`validateScheme`).

## Integración en Organon

Organon instala acd desde GitHub, fijado a un tag (no está en npm):

```bash
npm install github:La-Borbolla-Editorial/acd#v0.1.0
```

npm compila el paquete al instalarlo (`prepare`), así que no hace falta subir
`dist`. Lo que usa Organon:

- `fromPdfjs(n, page.view, items, page.getViewport({ scale: 1 }))` para el
  texto de cada hoja, y `prepareText` una vez por PDF.
- `detectWithReport` para el botón Detectar: `candidates` (verdes con
  `status: 'ok'`, naranjas `suspicious`, con `correction`) y `report.message`
  cuando no sale nada; `acceptCandidates` para aceptarlas.
- `addAnchor(…, origin: 'manual')`, `suggestAt` y `parseRef` para marcar a
  mano; `markStart` y `markEnd` para el comienzo y el fin del texto.
- `refAt` al pasar el ratón y `cite(mapa, esquema, inicio, fin)` al crear una
  ficha. `Position` es hoja (desde 1), altura relativa desde arriba (0 a 1) y,
  en hojas a dos columnas, `column`.
- El mapa es JSON (`acd/0.1`): `validateMap` al leerlo del proyecto. Guarda el
  esquema con el que se hizo, así que un mapa sigue sirviendo aunque cambien
  los esquemas incluidos.

## Pendiente

- Confirmar con la edición Vaticana que el número de la *Ordinatio* se reinicia
  con la distinción; «q. un.» ya existe como valor especial y se puede llevar
  allí.
- Probar `sententiae`, `summa` y los de Kant con PDFs reales (hasta ahora,
  solo hojas sintéticas).
- Libros de la *Metafísica* con letras griegas (Α, α, Β…): hoy, un esquema
  propio con esos valores.
- Hojas a dos columnas: reconocidas, pero sin probar con un PDF real.
- Más PDFs reales. Van en `fixtures/private/`, que git ignora (tienen
  derechos); `test/private.test.ts` se salta si no están.
  `node scripts/pdf-items.mjs archivo.pdf` vuelca los fragmentos de texto
  (requiere `npm run build`). Las pruebas de punta a punta con pdf.js usan PDFs
  generados (`test/helpers/pdf.ts`).

## Desarrollo

```bash
npm install
npm test
npm run build
```

Licencia MIT.
