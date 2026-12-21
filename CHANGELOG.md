# Cambios

## Sin publicar

- Esquemas nuevos: `sententiae` (comentarios a las Sentencias), `summa`
  (Tomás, Summa theologiae), `kant-krv` (Crítica de la razón pura, A/B) y
  `kant-aa` (Kant, edición de la Academia).
- Lugar dentro del artículo escolástico (arg., s.c., co., ad), detectado por
  las frases que abren cada parte (`Heading.where: "paragraph"`), en latín,
  inglés y castellano. Los encabezados pueden fijar valores (`Heading.set`).
- Valores especiales de un nivel (`Level.special`): «q. un.» cuenta como la 1.
- Un valor vacío en un ancla vacía el nivel («A —»).
- `parseRef` acepta el separador propio del nivel («A 51/B 75», «AA 4:421»).
- «[B 75]» ya no se corrige como si fuera «[875]».
- Un número suelto al principio de línea («29.») que no encaja en la
  secuencia se omite en vez de proponerse como sospechoso (suelen ser
  llamadas de nota).

## 0.1.0

Primera versión con tag, la que instala Organon 0.10.0.

- Mapa canónico de un PDF (`acd/0.1`): esquemas, anclas, fin del texto,
  interpolación de líneas, citas de una selección y lectura de referencias
  escritas a mano.
- Detección de marcas en el margen, entre corchetes y al principio de línea,
  y de encabezados, con corrección de errores del OCR y revisión de la
  secuencia.
- Detección que no se queda en blanco:
  - las expresiones ya no usan grupos con nombre repetidos, que algunos
    motores de JavaScript rechazan (la detección fallaba entera);
  - líneas rehechas desde la geometría: PDFs con OCR palabra por palabra o
    letra por letra, y números del margen pegados a la línea;
  - hojas giradas (/Rotate), con el viewport de pdf.js;
  - hojas a dos columnas, y márgenes tomados de una hoja vecina cuando hay
    poco texto;
  - tras un hueco de más de 20 hojas sin marcas, el texto sigue si siguen las
    marcas (antes, todo lo posterior quedaba sospechoso);
  - marcas entre paréntesis a media línea para Bekker y Stephanus, la columna
    sola («b») en el margen para Bekker, y números sueltos al principio del
    párrafo («29.», «§ 3») para la Ordinatio y los parágrafos.
- `detectWithReport` y `guessScheme`: por qué no salió nada y qué esquema
  encuentra marcas.
- Lo marcado a mano manda sobre lo detectado en la misma línea; `markStart`,
  `markEnd` y `clearDetected`.
- Esquemas como datos JSON, exportados como archivos, con `loadScheme` y
  `validateScheme`.
- Instalable desde GitHub (`prepare` compila el paquete).
