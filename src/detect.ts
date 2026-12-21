// Método 2: detectar las marcas canónicas impresas en el PDF (números en el
// margen, o entre corchetes dentro del texto) y proponerlas como anclas.
//
// No depende de ningún lector de PDF: recibe fragmentos de texto con sus
// coordenadas (ver `pdfjs.ts` para obtenerlos de pdf.js).

import { getScheme } from './map.js'
import { SAME_LINE, anchorsOf, shadows, applySet, comparePos, formatRef, refAt } from './resolve.js'
import { groupLines, layoutPages, pageLayout, type Column, type PageLayout, type Segment } from './layout.js'
import type { Anchor, CanonMap, Heading, MarkerPlace, Position, Ref, Scheme } from './types.js'
import { firstValue, levelNormalize, levelOrdinal, nextValue, numberAsValue, valueAt } from './values.js'

/** Fragmento de texto. Coordenadas en unidades del PDF, con origen ARRIBA a la izquierda. */
export interface TextItem {
  page: number
  str: string
  x: number
  y: number
  width: number
  height: number
}

export interface PageBox {
  page: number
  width: number
  height: number
}

export interface DetectOptions {
  /** Fracción superior de la hoja que se ignora (cabeceras, títulos corridos). */
  headerBand?: number
  /** Fracción inferior que se ignora (número de página, pie). */
  footerBand?: number
  /** Largo mínimo de un fragmento para tomarlo como línea del cuerpo del texto. */
  minBodyChars?: number
  /** Distancia mínima, en unidades del PDF, entre el cuerpo y una marca para que cuente como marginal. */
  marginGap?: number
  /**
   * Buscar en todo el PDF. Por omisión, si el mapa tiene anclas, se busca solo
   * desde la primera (lo anterior suele ser estudio introductorio) y nunca
   * después de un ancla de fin (`stop`) hasta la siguiente.
   */
  wholeDocument?: boolean
  /**
   * Hojas del PDF sin marcas a partir de las cuales una marca aislada es
   * sospechosa (una letra suelta en las notas, cien hojas después del texto).
   */
  maxPageGap?: number
}

export type FoundPlace = 'margin' | 'inline' | 'lineStart' | 'heading'

export interface Candidate extends Anchor {
  origin: 'detected'
  confidence: number
  /** `suspicious`: rompe la secuencia; hay que revisarla antes de aceptarla. */
  status: 'ok' | 'suspicious'
  /** Dónde se encontró: en el margen, dentro del texto (corchetes o paréntesis), al principio de línea o en un encabezado. */
  where: FoundPlace
  /** Texto encontrado en el PDF. */
  found: string
  /** En una marca sospechosa: el valor que debería ir ahí, si el hueco lo deja claro. */
  correction?: { set: Record<string, string>; ref: Ref; text: string }
  /** Referencia completa que regiría desde ahí. */
  ref: Ref
  text: string
}

const DEFAULTS: Required<DetectOptions> = { headerBand: 0.06, footerBand: 0.06, minBodyChars: 20, marginGap: 2, wholeDocument: false, maxPageGap: 20 }

/** Bordes izquierdo y derecho del cuerpo del texto de una hoja, o `null` si no hay cuerpo. */
export function bodyColumn(items: TextItem[], minChars: number): { left: number; right: number } | null {
  const page = items[0]?.page ?? 1
  const width = Math.max(0, ...items.map((i) => i.x + i.width)) * 2
  const l = pageLayout({ page, width, height: Infinity }, items, { headerBand: 0, footerBand: 0, minBodyChars: minChars, marginGap: 4 })
  const c = l.columns
  return c && !l.borrowed ? { left: c[0]!.left, right: c[c.length - 1]!.right } : null
}

interface Raw {
  page: number
  y: number
  x: number
  /** Columna, en hojas a dos columnas. */
  column?: number
  set: Record<string, string>
  where: FoundPlace
  found: string
  /** Encabezado sin número legible: el nivel toma el valor siguiente al vigente. */
  infer?: string
  /**
   * Pista débil (un número suelto, «29.»): solo cuenta si encaja en la
   * secuencia; si no, se omite en vez de proponerla como sospechosa (suelen
   * ser llamadas de nota).
   */
  weak?: boolean
  /** Frase de principio de párrafo («Praeterea»): solo sigue una numeración que ya corre. */
  paragraph?: boolean
}

/**
 * Corrige confusiones típicas del OCR en marcas numéricas: «(I)» → «(1)»,
 * «l0» → «10». Solo toca grupos formados únicamente por dígitos y esas letras,
 * y que contengan algún dígito o sean una sola letra.
 */
export function fixOcrDigits(s: string): string {
  const fix = (g: string) => g.replace(/\s+/g, '').replace(/[lI|![]/g, '1').replace(/[Oo]/g, '0').replace(/[EB]/g, '8').replace(/S/g, '5')
  // Contenido de corchetes o paréntesis: «(I)», «(4!)», «([19)», «( IE8)». Con más
  // de un carácter hace falta algún dígito; solo, únicamente lo que parece un 1.
  let out = s.replace(/([[(])(\s*[\dlIO|![EBSo](?:\s?[\dlIO|![EBSo]){0,3}\s*)([\])])/g, (m, a: string, g: string, b: string) => {
    const t = g.trim()
    // «[B 75]» (Kant, edición B) es un rótulo, no un 8 mal leído.
    if (/^[EBS]\s?\d+$/.test(t)) return m
    return /\d/.test(t) || /^[lI|!]$/.test(t) ? a + fix(t) + b : m
  })
  // Fragmento entero (marca marginal): «l2».
  if (/^[\dlIO|]{1,4}$/.test(out.trim()) && /\d/.test(out)) out = fix(out.trim())
  return out
}

/** Valores de los grupos con nombre, normalizados; `null` si alguno no vale. */
function setFrom(scheme: Scheme, groups: Record<string, string | undefined>): Record<string, string> | null {
  const set: Record<string, string> = {}
  for (const [k, v] of Object.entries(groups)) {
    if (v === undefined) continue
    const l = scheme.levels.find((x) => x.key === k)
    if (!l) continue
    // En un encabezado el número puede venir en romanos («QUAESTIO II») o en
    // palabras («Libro segundo», «Ad tertium»).
    const n = levelNormalize(l, fixOcrDigits(v)) ?? numberAsValue(l, v)
    if (n === null) return null
    set[k] = n
  }
  return Object.keys(set).length ? set : null
}

/** Línea de texto: fragmentos a la misma altura, de izquierda a derecha. */
export interface Line {
  page: number
  text: string
  x: number
  y: number
  width: number
  height: number
}

/** Junta los fragmentos de una hoja en líneas (un número en otro cuerpo de letra queda en su línea). */
export function joinLines(items: TextItem[]): Line[] {
  return groupLines(items).map((g) => {
    let text = ''
    for (const it of g) text += (text && !/\s$/.test(text) && !/^\s/.test(it.str) ? ' ' : '') + it.str
    const x = Math.min(...g.map((i) => i.x))
    const right = Math.max(...g.map((i) => i.x + i.width))
    const y = Math.min(...g.map((i) => i.y))
    return { page: g[0]!.page, text: text.replace(/\s+/g, ' ').trim(), x, y, width: right - x, height: Math.max(...g.map((i) => i.height)) }
  })
}

const ALL_PLACES: MarkerPlace[] = ['margin', 'inline', 'lineStart']

/** Expresiones de una marca. Cada una lleva el patrón una sola vez: los grupos con nombre repetidos no valen en todos los motores. */
interface CompiledMarker {
  where: MarkerPlace[]
  margin: RegExp
  inline: RegExp
  inlineParen: RegExp
  startBracket: RegExp
  startParen: RegExp
  startBare: RegExp
}

function compileMarkers(scheme: Scheme): CompiledMarker[] {
  return (scheme.markers ?? []).map((m) => ({
    where: m.where ?? ALL_PLACES,
    // En el margen, el tramo entero; se admiten corchetes, paréntesis o punto alrededor: «[327a]», «29.».
    margin: new RegExp(`^[\\[(]?\\s*(?:${m.pattern})\\s*[\\])]?\\.?$`, 'u'),
    inline: new RegExp(`\\[\\s*(?:${m.pattern})\\s*\\]`, 'gu'),
    inlineParen: new RegExp(`\\(\\s*(?:${m.pattern})\\s*\\)`, 'gu'),
    startBracket: new RegExp(`^\\[\\s*(?:${m.pattern})\\s*\\]`, 'u'),
    startParen: new RegExp(`^\\(\\s*(?:${m.pattern})\\s*\\)`, 'u'),
    startBare: new RegExp(`^(?:${m.pattern})(?<acdPunct>[.)])?(?=\\s|$)`, 'u'),
  }))
}

/** Columna a la que pertenece un tramo y si está en un margen. */
function placeOf(s: Segment, cols: Column[], gap: number): { column: number; margin: boolean } {
  const first = cols[0]!
  const last = cols[cols.length - 1]!
  if (s.x + s.width <= first.left - gap) return { column: 0, margin: true }
  if (s.x >= last.right + gap) return { column: cols.length - 1, margin: true }
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i]!
    if (s.x < c.right + gap && s.x + s.width > c.left - gap) return { column: i, margin: false }
    const next = cols[i + 1]
    if (next && s.x >= c.right + gap && s.x + s.width <= next.left - gap) {
      // Entre dos columnas: a la más cercana; a igual distancia, a la de la derecha.
      const dl = s.x - c.right
      const dr = next.left - (s.x + s.width)
      return { column: dl < dr ? i : i + 1, margin: true }
    }
  }
  return { column: 0, margin: false }
}

function findRaw(scheme: Scheme, layouts: PageLayout[], o: Required<DetectOptions>): Raw[] {
  const markers = compileMarkers(scheme)
  const headings = (scheme.headings ?? []).map((h) => ({ ...h, re: new RegExp(`^(?:${h.pattern})`, h.where === 'paragraph' ? 'u' : 'iu') }))
  const out: Raw[] = []
  for (const L of layouts) {
    const box = L.box
    const cols = L.columns
    const two = !!cols && cols.length > 1
    const col = (c: number) => (two ? { column: c } : {})
    if (headings.length && cols) out.push(...findHeadings(scheme, headings, L, o).map((r) => ({ ...r, ...col(r.column ?? 0) })))
    for (const line of L.lines) {
      if (line.furniture) continue
      const seen = new Set<number>() // columnas cuyo primer tramo de la línea ya se vio
      for (const seg of line.segments) {
        const original = seg.text
        const s = fixOcrDigits(original)
        const y = seg.y / box.height
        const place = cols ? placeOf(seg, cols, o.marginGap) : { column: 0, margin: false }
        if (place.margin) {
          for (const m of markers) {
            if (!m.where.includes('margin')) continue
            const g = m.margin.exec(s)?.groups
            const set = g && setFrom(scheme, g)
            if (set) { out.push({ page: box.page, y, x: seg.x, ...col(place.column), set, where: 'margin', found: original }); break }
          }
          continue
        }
        // Al principio de una línea: el primer tramo de la columna, que empieza
        // en el borde izquierdo del cuerpo o en la sangría de párrafo.
        const c = cols?.[place.column]
        const firstInColumn = !seen.has(place.column)
        seen.add(place.column)
        const atLineStart = firstInColumn && (!c || seg.x <= c.left + Math.max(40, 0.12 * (c.right - c.left)))
        let startLen = 0
        if (atLineStart) {
          for (const m of markers) {
            const tries: [RegExp][] = []
            if (m.where.includes('lineStart')) tries.push([m.startBracket], [m.startParen])
            // Número suelto con punto («29. Ad primum»): solo en letra del cuerpo,
            // no en las notas, que van en letra menor.
            if (m.where.includes('lineStartBare') && seg.height >= L.bodyHeight * 0.85) tries.push([m.startBare])
            for (const [re] of tries) {
              const hit = re.exec(s)
              // Suelto, un número solo necesita punto o paréntesis («29.»); con rótulo («§ 3», «n. 29»), no.
              if (hit && re === m.startBare && !hit.groups?.acdPunct && /^[\d\s]+$/.test(hit[0])) continue
              const set = hit?.groups && setFrom(scheme, hit.groups)
              if (hit && set) {
                out.push({ page: box.page, y, x: seg.x, ...col(place.column), set, where: 'lineStart', found: original.slice(0, hit[0].length), ...(re === m.startBare ? { weak: true } : {}) })
                startLen = hit[0].length
                break
              }
            }
            if (startLen) break
          }
        }
        for (const m of markers) {
          const res: RegExp[] = []
          if (m.where.includes('inline')) res.push(m.inline)
          if (m.where.includes('inlineParen')) res.push(m.inlineParen)
          for (const re of res) {
            for (const hit of s.matchAll(re)) {
              if (startLen && hit.index === 0) continue // ya contada como inicio de línea
              const set = hit.groups && setFrom(scheme, hit.groups)
              // Posición aproximada dentro del tramo, proporcional a los caracteres.
              const x = seg.x + (seg.width * (hit.index ?? 0)) / Math.max(1, s.length)
              if (set) out.push({ page: box.page, y, x, ...col(place.column), set, where: 'inline', found: hit[0] })
            }
          }
        }
      }
    }
  }
  return out.sort((a, b) => a.page - b.page || (a.column ?? 0) - (b.column ?? 0) || a.y - b.y || a.x - b.x)
}

/**
 * Encabezados: líneas cortas, con letra más grande que el cuerpo o centradas
 * (en su columna o en la hoja), que empiezan con el patrón de un encabezado
 * del esquema.
 */
function findHeadings(scheme: Scheme, headings: (Heading & { re: RegExp })[], L: PageLayout, o: Required<DetectOptions>): Raw[] {
  const out: Raw[] = []
  const cols = L.columns!
  const whole: Column = { left: cols[0]!.left, right: cols[cols.length - 1]!.right }
  for (const line of L.lines) {
    if (line.furniture) continue
    // Cada columna por separado; un encabezado que cruza las dos va con la primera.
    const groups = new Map<number, Segment[]>()
    for (const seg of line.segments) {
      const p = placeOf(seg, cols, o.marginGap)
      if (p.margin) continue
      let g = groups.get(p.column)
      if (!g) groups.set(p.column, (g = []))
      g.push(seg)
    }
    for (const [column, segs] of groups) {
      const text = segs.map((s) => s.text).join(' ').trim()
      const x = Math.min(...segs.map((s) => s.x))
      const width = Math.max(...segs.map((s) => s.x + s.width)) - x
      const height = Math.max(...segs.map((s) => s.height))
      const big = height >= L.bodyHeight * 1.2
      const centeredIn = (c: Column) => {
        const w = c.right - c.left
        return width < w * 0.7 && Math.abs(x + width / 2 - (c.left + c.right) / 2) < w * 0.1
      }
      const looksHeading = text.length <= 80 && (big || centeredIn(cols[column]!) || centeredIn(whole))
      // Principio de párrafo: el borde izquierdo de la columna o su sangría, en letra del cuerpo.
      const c = cols[column]!
      const atStart = x <= c.left + Math.max(40, 0.12 * (c.right - c.left)) && height >= L.bodyHeight * 0.85 && !big
      if (!looksHeading && !atStart) continue
      for (const h of headings) {
        if (h.where === 'paragraph' ? !atStart : !looksHeading) continue
        const hit = h.re.exec(text)
        if (!hit) continue
        const groups = Object.fromEntries(Object.entries(hit.groups ?? {}).filter(([, v]) => v !== undefined))
        const found = Object.keys(groups).length ? setFrom(scheme, groups) : {}
        // Una palabra que no es un número («Libro de los muertos», «A la luz») no es encabezado.
        if (!found && Object.values(groups).every((v) => /^\p{L}+$/u.test(v!))) continue
        const set = { ...h.set, ...found }
        // Un número ilegible no descarta el encabezado: se infiere el siguiente.
        out.push({
          page: L.box.page, y: line.y / L.box.height, x, column, set, where: 'heading', found: hit[0].trim(),
          ...(h.level in set ? {} : { infer: h.level }),
          ...(h.where === 'paragraph' ? { paragraph: true } : {}),
        })
        break
      }
    }
  }
  return out
}

/** Clave comparable de una referencia: el orden de cada nivel (−1 si no tiene valor). */
function key(scheme: Scheme, ref: Ref): number[] {
  return scheme.levels.map((l) => (ref[l.key] === undefined ? -1 : (levelOrdinal(l, ref[l.key]!) ?? -1)))
}

function cmpKey(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!
  return 0
}

/** Índices de la subsecuencia estrictamente creciente más larga (n·log n: un PDF largo da miles de marcas). */
function longestIncreasing(keys: number[][]): Set<number> {
  const tails: number[] = [] // tails[k]: índice del menor final de una cadena de largo k + 1
  const prev = keys.map(() => -1)
  for (let i = 0; i < keys.length; i++) {
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cmpKey(keys[tails[mid]!]!, keys[i]!) < 0) lo = mid + 1
      else hi = mid
    }
    // A igual valor, se queda la primera marca: la repetida es la sospechosa.
    if (lo < tails.length && cmpKey(keys[tails[lo]!]!, keys[i]!) === 0) continue
    if (lo > 0) prev[i] = tails[lo - 1]!
    tails[lo] = i
  }
  const chain = new Set<number>()
  for (let i = tails.length ? tails[tails.length - 1]! : -1; i >= 0; i = prev[i]!) chain.add(i)
  return chain
}

/** Paso entre dos referencias consecutivas: 1 si es la siguiente esperada. */
function step(scheme: Scheme, a: Ref, b: Ref): number {
  const ka = key(scheme, a)
  const kb = key(scheme, b)
  const d = ka.findIndex((v, i) => v !== kb[i])
  if (d < 0) return 0
  const diff = kb[d]! - ka[d]!
  if (ka[d] === -1) return 1 // aparece un nivel que no tenía valor
  // Si cambió un nivel superior, los inferiores deberían empezar de nuevo, o
  // seguir igual si su numeración es continua (el número de la Ordinatio a
  // través de las cuestiones).
  const lowerFresh = scheme.levels.slice(d + 1).every((l, j) => {
    const vb = kb[d + 1 + j]!
    const va = ka[d + 1 + j]!
    return vb === -1 || vb <= (Array.isArray(l.values) ? 0 : 1) || vb === va || vb === va + 1
  })
  return lowerFresh ? diff : diff + 1
}

/** Qué pasó en una detección, para explicar por qué no salió nada. */
export interface DetectReport {
  /** Hojas del PDF. */
  pages: number
  /** Hojas con texto (las demás son imágenes sin OCR). */
  pagesWithText: number
  /** Hojas a dos columnas. */
  twoColumnPages: number
  /** Marcas del esquema encontradas en todo el PDF, antes de filtrar. */
  found: number
  /** De ellas, las que quedan fuera del texto (antes de la primera ancla o tras un ancla de fin). */
  outsideText: number
  ok: number
  suspicious: number
  /**
   * Causa probable si no hay propuestas seguras:
   * - `no-text`: el PDF no tiene texto (escaneado sin OCR).
   * - `no-marks`: no hay marcas de este esquema (¿otro esquema? ver `otherSchemes`).
   * - `outside-text`: hay marcas, pero todas fuera del texto marcado.
   * - `all-suspicious`: hay marcas, pero ninguna forma una secuencia creíble.
   */
  problem?: 'no-text' | 'no-marks' | 'outside-text' | 'all-suspicious'
  /** Explicación en castellano, para mostrarla tal cual. */
  message?: string
  /** Con `no-marks`: otros esquemas del mapa que sí encuentran marcas, el mejor primero. */
  otherSchemes?: { id: string; name: string; found: number }[]
}

/** Texto de las hojas preparado para detectar varias veces (con otro esquema, tras aceptar). */
export interface PreparedText {
  layouts: PageLayout[]
  options: Required<DetectOptions>
}

/** Analiza la disposición de las hojas una vez; `detect` acepta el resultado en lugar de hojas y fragmentos. */
export function prepareText(pages: PageBox[], items: TextItem[], options: DetectOptions = {}): PreparedText {
  const o = { ...DEFAULTS, ...options }
  return { layouts: layoutPages(pages, items, o), options: o }
}

/**
 * Detecta marcas del esquema y las devuelve como anclas propuestas, en orden
 * de lectura. Las anclas ya presentes en el mapa se toman como ciertas: una
 * marca que las contradice queda como sospechosa. Una marca que repite lo
 * que fija un ancla del mapa se omite; si repite otra marca detectada, es
 * sospechosa (suele ser un error del OCR: «(105)» dos veces).
 */
export function detect(
  map: Pick<CanonMap, 'schemes' | 'anchors'>,
  schemeId: string,
  pages: PageBox[] | PreparedText,
  items: TextItem[] = [],
  options: DetectOptions = {},
): Candidate[] {
  return detectWithReport(map, schemeId, pages, items, options).candidates
}

/** Como `detect`, y además un informe de lo que encontró y, si no salió nada, por qué. */
export function detectWithReport(
  map: Pick<CanonMap, 'schemes' | 'anchors'>,
  schemeId: string,
  pages: PageBox[] | PreparedText,
  items: TextItem[] = [],
  options: DetectOptions = {},
): { candidates: Candidate[]; report: DetectReport } {
  const prepared = Array.isArray(pages) ? prepareText(pages, items, options) : pages
  const o = Array.isArray(pages) ? prepared.options : { ...prepared.options, ...options }
  const scheme = getScheme(map, schemeId)
  const fixed = anchorsOf(map, schemeId)
  const all = findRaw(scheme, prepared.layouts, o)
  const candidates = sequence(map, scheme, fixed, all, o)
  const L = prepared.layouts
  const ok = candidates.filter((c) => c.status === 'ok').length
  const report: DetectReport = {
    pages: L.length,
    pagesWithText: L.filter((l) => l.textItems > 0).length,
    twoColumnPages: L.filter((l) => (l.columns?.length ?? 0) > 1).length,
    found: all.length,
    outsideText: o.wholeDocument ? 0 : all.filter((r) => !inText(fixed, r)).length,
    ok,
    suspicious: candidates.length - ok,
  }
  if (ok === 0) {
    if (report.pagesWithText === 0) {
      report.problem = 'no-text'
      report.message = 'El PDF no tiene texto: es una imagen escaneada sin OCR. Pásalo por un OCR (o marca las anclas a mano).'
    } else if (report.found === 0) {
      report.problem = 'no-marks'
      const others = map.schemes.filter((x) => x.id !== schemeId)
        .map((x) => ({ id: x.id, name: x.name, found: sequence(map, x, [], findRaw(x, L, o), { ...o, wholeDocument: true }).filter((c) => c.status === 'ok').length }))
        .filter((x) => x.found >= 3)
        .sort((a, b) => b.found - a.found)
      if (others.length) report.otherSchemes = others
      report.message = `No encontré marcas de «${scheme.name}» en el PDF.` + (others[0] ? ` Con «${others[0].name}» encuentro ${others[0].found}: ¿es ese el esquema?` : ' Marca las anclas a mano.')
    } else if (report.outsideText === report.found) {
      report.problem = 'outside-text'
      report.message = `Encontré ${report.found} marcas, pero todas fuera del texto: antes de la primera ancla o después de un fin del texto. Revisa dónde marcaste el comienzo.`
    } else {
      report.problem = 'all-suspicious'
      report.message = `Encontré ${report.found} marcas, pero ninguna sigue una secuencia creíble con las anclas del mapa. Revisa las anclas a mano o marca una al comienzo del texto.`
    }
  }
  return { candidates, report }
}

/** De las marcas encontradas a las propuestas: secuencia, sospechas y correcciones. */
function sequence(
  map: Pick<CanonMap, 'schemes' | 'anchors'>,
  scheme: Scheme,
  fixed: Anchor[],
  all: Raw[],
  o: Required<DetectOptions>,
): Candidate[] {
  const schemeId = scheme.id
  // Copia: los encabezados sin número reciben su valor al recorrerlos.
  // Una marca en la misma línea que un ancla del mapa sobre el mismo nivel ya
  // está resuelta: el ancla dice lo mismo, o alguien la corrigió (el ancla
  // manual suele quedar un poco más arriba o más abajo que la marca impresa).
  const raw = all.map((r) => ({ ...r })).filter((r) => !fixed.some((a) =>
    a.page === r.page && (a.column ?? 0) === (r.column ?? 0) && Math.abs(a.y - r.y) < SAME_LINE && Object.keys(r.set).some((k) => k in a.set)))
    .filter((r) => o.wholeDocument || inText(fixed, r))
  const fixedRefs = fixed.map((a) => ({ a, ref: refAt(map, schemeId, a) }))

  // Recorrido en orden con las anclas fijas intercaladas: referencia tentativa de cada marca.
  type Ev = { fixed: Anchor } | { raw: Raw; idx: number }
  const events: Ev[] = [...fixed.map((a) => ({ fixed: a })), ...raw.map((r, idx) => ({ raw: r, idx }))]
  const posOf = (e: Ev): Position => ('fixed' in e ? e.fixed : { page: e.raw.page, y: e.raw.y, ...(e.raw.column !== undefined ? { column: e.raw.column } : {}) })
  events.sort((a, b) => comparePos(posOf(a), posOf(b)) || ('fixed' in a ? -1 : 0) - ('fixed' in b ? -1 : 0))

  // Segmentos entre anclas fijas; dentro de cada uno, la cadena creciente más larga.
  const tentative: { idx: number; before: Ref; ref: Ref }[][] = [[]]
  const bounds: { low: number[] | null; high: number[] | null }[] = [{ low: null, high: null }]
  let state: Ref = {}
  let fromFixed = true
  for (const e of events) {
    if ('fixed' in e) {
      state = e.fixed.stop ? {} : applySet(scheme, state, e.fixed.set)
      fromFixed = true
      // Un ancla de fin no acota: lo que sigue a ella ya no se compara con lo anterior.
      const k = e.fixed.stop ? null : key(scheme, state)
      if (k) bounds[bounds.length - 1]!.high = k
      tentative.push([])
      bounds.push({ low: k, high: null })
    } else {
      // Lo que el encabezado fija va primero: «Praeterea» tras «Sed contra» sigue la numeración de s.c.
      if (e.raw.infer) e.raw.set = { ...e.raw.set, ...inferNext(scheme, applySet(scheme, state, e.raw.set), e.raw.infer, !!e.raw.paragraph) }
      const ref = applySet(scheme, state, e.raw.set)
      const same = cmpKey(key(scheme, ref), key(scheme, state)) === 0
      // Lo que ya dice un ancla, o un encabezado que repite otro («Questions 5 and 6» … «Question 5»), sobra.
      if (same && (fromFixed || e.raw.where === 'heading')) continue
      tentative[tentative.length - 1]!.push({ idx: e.idx, before: state, ref })
      state = ref
      fromFixed = false
    }
  }

  const accepted = new Set<number>()
  // Hoja de cada ancla fija, en el orden de los segmentos (el segmento s empieza tras la s-ésima).
  const fixedPages = events.filter((e): e is { fixed: Anchor } => 'fixed' in e).map((e) => e.fixed.page)
  tentative.forEach((seg, s) => {
    const { low, high } = bounds[s]!
    const inside = seg.filter((t) => {
      const k = key(scheme, t.ref)
      return (!low || cmpKey(k, low) > 0) && (!high || cmpKey(k, high) < 0)
    })
    const chainSet = longestIncreasing(inside.map((t) => key(scheme, t.ref)))
    const chain = inside.filter((_, i) => chainSet.has(i))
    // Una marca de la cadena muy lejos de la anterior está aislada: sospechosa
    // (una letra suelta en las notas, cien hojas después del texto). Pero si
    // la siguen otras marcas cercanas, es que el texto sigue tras un hueco
    // (láminas, hojas sin OCR) y se acepta.
    let lastPage = s > 0 ? fixedPages[s - 1]! : null
    chain.forEach((t, i) => {
      const r = raw[t.idx]!
      if (lastPage !== null && r.page - lastPage > o.maxPageGap && r.where !== 'heading') {
        const next = chain.slice(i + 1, i + 3).map((x) => raw[x.idx]!.page)
        const resumes = next.length === 2 && next[1]! - r.page <= o.maxPageGap
        if (!resumes) return
      }
      accepted.add(t.idx)
      lastPage = r.page
    })
  })
  const considered = new Set(tentative.flat().map((t) => t.idx))

  // Segunda pasada: referencias definitivas heredando solo de lo aceptado.
  const out: Candidate[] = []
  const before: Ref[] = []
  state = {}
  for (const e of events) {
    if ('fixed' in e) { state = e.fixed.stop ? {} : applySet(scheme, state, e.fixed.set); continue }
    if (!considered.has(e.idx)) continue
    const r = e.raw
    const ref = applySet(scheme, state, r.set)
    const ok = accepted.has(e.idx)
    if (!ok && r.weak) continue
    let confidence = 0.2
    before.push(state)
    if (ok) {
      const st = step(scheme, state, ref)
      confidence = r.infer ? 0.5 : (r.where !== 'margin' ? 0.7 : 0.6) + (st === 1 ? 0.3 : st <= 3 ? 0.1 : 0)
      state = ref
    }
    out.push({
      scheme: schemeId, page: r.page, y: r.y, ...(r.column !== undefined ? { column: r.column } : {}), set: r.set, origin: 'detected',
      confidence: Math.round(confidence * 100) / 100,
      status: ok ? 'ok' : 'suspicious', where: r.where, found: r.found, ref, text: formatRef(scheme, ref),
    })
  }
  // Correcciones: el siguiente punto seguro (ancla del mapa o marca aceptada)
  // que cambie el nivel más bajo.
  const sure = [...fixedRefs.map(({ a, ref }) => ({ pos: a as Position, ref })), ...out.filter((x) => x.status === 'ok').map((x) => ({ pos: x as Position, ref: x.ref }))]
    .sort((a, b) => comparePos(a.pos, b.pos))
  out.forEach((c, i) => {
    if (c.status !== 'suspicious') return
    const prev = before[i]!
    const low = [...scheme.levels].reverse().find((l) => prev[l.key] !== undefined)
    const next = sure.find((x) => comparePos(x.pos, c) > 0 && (!low || x.ref[low.key] !== prev[low.key]))
    const fix = next && expectedBetween(scheme, prev, next.ref)
    if (fix) c.correction = fix
  })
  return out
}

/**
 * Esquema más probable para un PDF entre los dados: el que más marcas en
 * secuencia encuentra. Útil cuando no sale nada porque el esquema elegido no
 * es el de la obra.
 */
export function guessScheme(schemes: Scheme[], pages: PageBox[] | PreparedText, items: TextItem[] = []): { id: string; name: string; found: number }[] {
  const prepared = Array.isArray(pages) ? prepareText(pages, items) : pages
  const o = { ...prepared.options, wholeDocument: true }
  const map = { schemes, anchors: [] }
  return schemes
    .map((s) => ({ id: s.id, name: s.name, found: sequence(map, s, [], findRaw(s, prepared.layouts, o), o).filter((c) => c.status === 'ok').length }))
    .sort((a, b) => b.found - a.found)
}

/**
 * Si entre dos referencias aceptadas cabe exactamente un valor en el nivel más
 * bajo (n. 7 … n. 9), ese valor es la corrección probable de una marca
 * sospechosa que está en medio.
 */
function expectedBetween(scheme: Scheme, prev: Ref, next: Ref): Candidate['correction'] {
  let d = -1
  for (let i = scheme.levels.length - 1; i >= 0; i--) if (prev[scheme.levels[i]!.key] !== undefined) { d = i; break }
  if (d < 0) return undefined
  const l = scheme.levels[d]!
  // Deben coincidir los niveles que reinician este (en la Ordinatio, hasta la
  // distinción): el número corre a través de las cuestiones.
  const r = l.resetOn !== undefined ? l.resetOn : d > 0 ? scheme.levels[d - 1]!.key : null
  const upto = r === null ? -1 : scheme.levels.findIndex((u) => u.key === r)
  if (scheme.levels.slice(0, upto + 1).some((u) => prev[u.key] !== next[u.key]) || next[l.key] === undefined) return undefined
  const a = levelOrdinal(l, prev[l.key]!)
  const b = levelOrdinal(l, next[l.key]!)
  if (a === null || b === null || b - a !== 2) return undefined
  const v = valueAt(l.values, a + 1)
  if (v === null) return undefined
  const set = { [l.key]: v }
  const ref = applySet(scheme, prev, set)
  return { set, ref, text: formatRef(scheme, ref) }
}

/**
 * ¿Está la marca dentro del texto? Sin anclas, todo lo está. Con anclas, desde
 * la primera y fuera de los tramos que abre un ancla de fin.
 */
function inText(fixed: Anchor[], r: Raw): boolean {
  if (fixed.length === 0) return true
  let last: Anchor | null = null
  for (const a of fixed) {
    if (comparePos(a, { page: r.page, y: r.y, ...(r.column !== undefined ? { column: r.column } : {}) }) <= 0) last = a
    else break
  }
  return last !== null && !last.stop
}

/** Valor siguiente del nivel, o el primero si no tiene. */
function inferNext(scheme: Scheme, state: Ref, levelKey: string, needCurrent = false): Record<string, string> {
  const l = scheme.levels.find((x) => x.key === levelKey)
  if (!l) return {}
  const cur = state[levelKey]
  // Una frase («Praeterea», «Further») solo sigue una numeración que ya corre:
  // en la respuesta del artículo no hay argumentos que contar.
  if (needCurrent && cur === undefined) return {}
  const v = cur === undefined ? firstValue(l.values) : nextValue(l.values, cur)?.value
  return v ? { [levelKey]: v } : {}
}

/**
 * Añade al mapa los candidatos aceptados, como anclas detectadas. Los que caen
 * en la misma línea que un ancla a mano sobre el mismo nivel no entran: lo
 * marcado a mano manda.
 */
export function acceptCandidates<M extends Pick<CanonMap, 'anchors'>>(map: M, candidates: Candidate[]): M {
  const stamp = Date.now().toString(36)
  const anchors: Anchor[] = candidates
    .filter((c) => !map.anchors.some((a) => a.origin === 'manual' && a.scheme === c.scheme && shadows(a, c)))
    .map((c, i) => ({
      id: `d${stamp}-${c.page}-${Math.round(c.y * 1000)}-${i}`,
      scheme: c.scheme, page: c.page, y: c.y, ...(c.column !== undefined ? { column: c.column } : {}),
      set: c.set, origin: 'detected', confidence: c.confidence,
    }))
  return { ...map, anchors: [...map.anchors, ...anchors] }
}
