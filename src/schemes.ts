// Esquemas incluidos. Son datos, no código: cada uno es un archivo JSON en
// `schemes/`, con la misma forma que `Scheme`, y se exportan también como
// archivos (`acd/schemes/ordinatio.json`) para que una aplicación pueda
// copiarlos a un proyecto o, más adelante, descargar otros. Un esquema propio
// se carga con `loadScheme`.

import bekkerJson from './schemes/bekker.json' with { type: 'json' }
import ordinatioJson from './schemes/ordinatio.json' with { type: 'json' }
import paragraphsJson from './schemes/paragraphs.json' with { type: 'json' }
import stephanusJson from './schemes/stephanus.json' with { type: 'json' }
import { loadScheme } from './map.js'
import type { Scheme } from './types.js'

/** Duns Escoto, Ordinatio (ed. Vaticana): «II d. 3 p. 1 q. 1 n. 29». */
export const ordinatio: Scheme = loadScheme(ordinatioJson)

/** Platón, Stephanus: «327a», «327a3», «II, 368a». */
export const stephanus: Scheme = loadScheme(stephanusJson)

/** Aristóteles, Bekker: «1094a1», «IV 2, 1003a33». */
export const bekker: Scheme = loadScheme(bekkerJson)

/** Parágrafos: «§ 43». */
export const paragraphs: Scheme = loadScheme(paragraphsJson)

export const builtinSchemes: Scheme[] = [ordinatio, stephanus, bekker, paragraphs]
