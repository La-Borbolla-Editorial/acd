// Esquemas incluidos. Son datos, no código: cada uno es un archivo JSON en
// `schemes/`, con la misma forma que `Scheme`, y se exportan también como
// archivos (`acd/schemes/ordinatio.json`) para que una aplicación pueda
// copiarlos a un proyecto o, más adelante, descargar otros. Un esquema propio
// se carga con `loadScheme`.

import bekkerJson from './schemes/bekker.json' with { type: 'json' }
import kantAaJson from './schemes/kant-aa.json' with { type: 'json' }
import kantKrvJson from './schemes/kant-krv.json' with { type: 'json' }
import ordinatioJson from './schemes/ordinatio.json' with { type: 'json' }
import paragraphsJson from './schemes/paragraphs.json' with { type: 'json' }
import sententiaeJson from './schemes/sententiae.json' with { type: 'json' }
import stephanusJson from './schemes/stephanus.json' with { type: 'json' }
import summaJson from './schemes/summa.json' with { type: 'json' }
import { loadScheme } from './map.js'
import type { Scheme } from './types.js'

/** Duns Escoto, Ordinatio (ed. Vaticana): «II d. 3 p. 1 q. 1 n. 29». */
export const ordinatio: Scheme = loadScheme(ordinatioJson)

/** Platón, Stephanus: «327a», «327a3», «II, 368a». */
export const stephanus: Scheme = loadScheme(stephanusJson)

/** Aristóteles, Bekker: «1094a1», «IV 2, 1003a33». */
export const bekker: Scheme = loadScheme(bekkerJson)

/** Comentarios a las Sentencias: «II d. 3 q. 1 a. 2 ad 3», «I d. 17 q. un. a. 1 co.». */
export const sententiae: Scheme = loadScheme(sententiaeJson)

/** Tomás de Aquino, Summa theologiae: «I-II q. 90 a. 4 ad 2». */
export const summa: Scheme = loadScheme(summaJson)

/** Kant, Crítica de la razón pura por las dos ediciones: «A 51/B 75». */
export const kantKrv: Scheme = loadScheme(kantKrvJson)

/** Kant, edición de la Academia: «AA 4:421», «AA 4:421.12». */
export const kantAa: Scheme = loadScheme(kantAaJson)

/** Parágrafos: «§ 43». */
export const paragraphs: Scheme = loadScheme(paragraphsJson)

export const builtinSchemes: Scheme[] = [ordinatio, sententiae, summa, stephanus, bekker, kantKrv, kantAa, paragraphs]
