// Disposición del texto de cada hoja: líneas, tramos, columnas del cuerpo y
// márgenes. Es lo que permite a la detección saber si una marca está en el
// margen, al principio de una línea o en un encabezado.
//
// pdf.js no siempre da una línea por fragmento: en muchos PDFs escaneados con
// OCR cada palabra (o cada letra) es un fragmento aparte, y a veces el número
// del margen viene pegado a la línea. Aquí se reconstruyen líneas y tramos
// (trozos de una línea separados por un hueco grande) a partir de la geometría,
// sin fiarse de cómo vino partido el texto.

import type { PageBox, TextItem } from './detect.js'

/** Trozo de una línea: fragmentos contiguos, sin un hueco grande entre ellos. */
export interface Segment {
  page: number
  text: string
  x: number
  y: number
  width: number
  height: number
}

/** Columna del cuerpo del texto: bordes izquierdo y derecho. */
export interface Column {
  left: number
  right: number
}

export interface LayoutLine {
  y: number
  height: number
  segments: Segment[]
  /** En la franja de cabecera o de pie y sin texto de cuerpo: cabecera, pie, número de página. */
  furniture: boolean
}

export interface PageLayout {
  box: PageBox
  lines: LayoutLine[]
  /** Columnas del cuerpo (una o dos), o `null` si la hoja no tiene cuerpo reconocible. */
  columns: Column[] | null
  /** Las columnas se tomaron de otra hoja (esta tiene poco texto). */
  borrowed: boolean
  /** Alto típico de la letra del cuerpo. */
  bodyHeight: number
  /** Número de fragmentos de texto no vacíos. */
  textItems: number
}

export interface LayoutOptions {
  headerBand: number
  footerBand: number
  minBodyChars: number
  marginGap: number
}

function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]!
}

function median(xs: number[]): number {
  return quantile(xs, 0.5)
}

/** Bordes izquierdo y derecho del cuerpo, a partir de sus líneas largas. */
function columnOf(lines: { x: number; width: number }[]): Column {
  // La mayoría de las líneas empiezan en el margen izquierdo y llegan al derecho;
  // las sangrías y los finales de párrafo quedan por dentro. Si el borde se ve
  // (un tercio de las líneas lo comparten), se toma ese: así no lo mueven los
  // números del margen pegados a la línea, que pueden ser una de cada cinco.
  const lefts = lines.map((l) => l.x)
  const rights = lines.map((l) => l.x + l.width)
  return {
    left: edge(lefts, 'min') ?? quantile(lefts, 0.2),
    right: edge(rights, 'max') ?? quantile(rights, 0.8),
  }
}

/** Valor que comparte al menos un tercio de las líneas (±3 unidades), o `null`. */
function edge(xs: number[], prefer: 'min' | 'max'): number | null {
  const s = [...xs].sort((a, b) => a - b)
  let best: { n: number; x: number } | null = null
  for (let i = 0, j = 0; i < s.length; i++) {
    while (s[i]! - s[j]! > 6) j++
    const n = i - j + 1
    const x = median(s.slice(j, i + 1))
    if (!best || n > best.n || (n === best.n && (prefer === 'min' ? x < best.x : x > best.x))) best = { n, x }
  }
  return best && best.n >= Math.max(3, xs.length / 3) ? best.x : null
}

/** Junta fragmentos en el orden de lectura, con un espacio donde hay hueco. */
function joinText(items: TextItem[]): string {
  let text = ''
  let prev: TextItem | null = null
  for (const it of items) {
    if (prev) {
      const gap = it.x - (prev.x + prev.width)
      const h = Math.max(prev.height, it.height)
      const space = /\s$/.test(text) || /^\s/.test(it.str) || gap > 0.15 * h
      if (space) text += ' '
    }
    text += it.str
    prev = it
  }
  return text.replace(/\s+/g, ' ').trim()
}

function segmentOf(items: TextItem[]): Segment {
  const x = Math.min(...items.map((i) => i.x))
  const right = Math.max(...items.map((i) => i.x + i.width))
  return {
    page: items[0]!.page,
    text: joinText(items),
    x,
    y: Math.min(...items.map((i) => i.y)),
    width: right - x,
    height: Math.max(...items.map((i) => i.height)),
  }
}

/** Agrupa los fragmentos de una hoja en líneas: misma altura, de izquierda a derecha. */
export function groupLines(items: TextItem[]): TextItem[][] {
  const sorted = [...items].sort((a, b) => a.y + a.height / 2 - (b.y + b.height / 2))
  const groups: TextItem[][] = []
  for (const it of sorted) {
    const c = it.y + it.height / 2
    const g = groups[groups.length - 1]
    const ref = g?.[0]
    if (g && ref && Math.abs(c - (ref.y + ref.height / 2)) <= 0.6 * Math.max(ref.height, it.height)) g.push(it)
    else groups.push([it])
  }
  for (const g of groups) g.sort((a, b) => a.x - b.x)
  return groups
}

/** Parte una línea donde el hueco entre fragmentos es mayor que una letra. */
function splitByGaps(line: TextItem[]): TextItem[][] {
  const out: TextItem[][] = []
  let cur: TextItem[] = []
  let right = -Infinity
  for (const it of line) {
    const h = Math.max(it.height, cur[cur.length - 1]?.height ?? 0)
    if (cur.length && it.x - right > Math.max(1.0 * h, 6)) { out.push(cur); cur = [] }
    cur.push(it)
    right = Math.max(right, it.x + it.width)
  }
  if (cur.length) out.push(cur)
  return out
}

/** ¿Hay dos columnas? Las líneas largas se reparten a un lado y otro del centro, sin cruzarlo. */
function findColumns(long: Segment[], width: number): Column[] | null {
  if (long.length < 3) return null
  const mid = width / 2
  const slack = width * 0.04
  const left = long.filter((s) => s.x + s.width <= mid + slack)
  const right = long.filter((s) => s.x >= mid - slack)
  if (left.length >= 3 && right.length >= 3 && left.length + right.length >= long.length * 0.8) {
    const a = columnOf(left)
    const b = columnOf(right)
    if (b.left - a.right > 4) return [a, b]
  }
  return [columnOf(long)]
}

/** Disposición de una hoja. `fallback`: columnas de otra hoja, para hojas con poco texto. */
export function pageLayout(box: PageBox, items: TextItem[], o: LayoutOptions, fallback?: Column[] | null): PageLayout {
  const onPage = items.filter((it) => it.page === box.page && it.str.trim() !== '')
  const rawLines = groupLines(onPage).map((l) => splitByGaps(l).map(segmentOf))
  const long = rawLines.flat().filter((s) => s.text.length >= o.minBodyChars)
  let columns = findColumns(long, box.width)
  const borrowed = columns === null && !!fallback
  if (columns === null && fallback) columns = fallback
  const bodyHeight = median(long.map((s) => s.height)) || median(onPage.map((i) => i.height)) || 10

  // Un número de margen pegado a la línea (hueco pequeño) queda dentro del
  // tramo; se separa por los bordes del cuerpo.
  const lines: LayoutLine[] = groupLines(onPage).map((line) => {
    let parts = splitByGaps(line)
    if (columns) parts = parts.flatMap((p) => splitAtEdges(p, columns!, o.marginGap))
    const segments = parts.map(segmentOf)
    const y = Math.min(...segments.map((s) => s.y))
    const height = Math.max(...segments.map((s) => s.height))
    const inBand = y < box.height * o.headerBand || y + height > box.height * (1 - o.footerBand)
    // En la franja de cabecera o pie solo cuenta una línea que sea claramente
    // del cuerpo: una marca del margen junto a la primera línea del texto vale;
    // la cabecera corrida y el número de página, no.
    const bodyLine = !!columns && segments.some((s) => columns!.some((c) => s.width >= (c.right - c.left) * 0.6 && s.x < c.right && s.x + s.width > c.left))
    return { y, height, segments, furniture: inBand && !bodyLine }
  })
  return { box, lines, columns, borrowed, bodyHeight, textItems: onPage.length }
}

/** Separa los fragmentos que quedan fuera de las columnas (en el margen). */
function splitAtEdges(items: TextItem[], columns: Column[], gap: number): TextItem[][] {
  const zone = (it: TextItem): number => {
    // −1: margen izquierdo, columnas: 0, 2…, entre columnas: 1, 3…, margen derecho: 2·n − 1.
    let z = -1
    for (let i = 0; i < columns.length; i++) {
      const c = columns[i]!
      if (it.x + it.width <= c.left - gap) return z
      z = 2 * i
      if (it.x < c.right + gap) return z
      z = 2 * i + 1
    }
    return z
  }
  const out: TextItem[][] = []
  let cur: TextItem[] = []
  let curZone: number | null = null
  for (const it of items) {
    const z = zone(it)
    // Solo se corta entre márgenes y cuerpo; un fragmento que cruza el borde se queda donde está.
    const isMargin = z % 2 !== 0
    if (cur.length && curZone !== null && z !== curZone && (isMargin || curZone % 2 !== 0)) { out.push(cur); cur = [] }
    cur.push(it)
    curZone = z
  }
  if (cur.length) out.push(cur)
  return out
}

/**
 * Disposición de todas las hojas. Una hoja con poco texto (final de capítulo)
 * toma las columnas de la hoja más cercana de la misma paridad, porque recto y
 * verso suelen tener los márgenes invertidos.
 */
export function layoutPages(pages: PageBox[], items: TextItem[], o: LayoutOptions): PageLayout[] {
  const byPage = new Map<number, TextItem[]>()
  for (const it of items) {
    let l = byPage.get(it.page)
    if (!l) byPage.set(it.page, (l = []))
    l.push(it)
  }
  const first = pages.map((box) => pageLayout(box, byPage.get(box.page) ?? [], o))
  return first.map((l, i) => {
    if (l.columns || l.textItems === 0) return l
    for (let d = 2; d <= 10; d += 2) {
      for (const j of [i - d, i + d]) {
        const other = first[j]
        if (other?.columns && !other.borrowed && Math.abs(other.box.width - l.box.width) < 2) {
          return pageLayout(l.box, byPage.get(l.box.page) ?? [], o, other.columns)
        }
      }
    }
    return l
  })
}
