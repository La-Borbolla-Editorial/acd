// Casos en los que la detección no encontraba ninguna ancla, y lo nuevo para Organon.

import { expect, test } from 'vitest'
import {
  acceptCandidates, addAnchor, bekker, builtinSchemes, clearDetected, createMap, detect, detectWithReport, guessScheme,
  loadScheme, markEnd, markStart, ordinatio, paragraphs, prepareText, refAt, stephanus, validateMap, validateScheme,
  type PageBox, type TextItem,
} from '../src/index.js'
import { makePdf, pdfItems, type PdfText } from './helpers/pdf.js'

const W = 600
const H = 800
const WORDS = 'Ad primum dico quod ista ratio non concludit propositum'.split(' ')
const boxes = (n: number): PageBox[] => Array.from({ length: n }, (_, i) => ({ page: i + 1, width: W, height: H }))

type Split = 'line' | 'word' | 'char'

/** Línea del cuerpo partida como la daría pdf.js según el PDF: entera, por palabras o por letras. */
function bodyLine(page: number, x: number, y: number, text: string, split: Split, h = 10): TextItem[] {
  const cw = h * 0.5 // ancho de una letra
  if (split === 'line') return [{ page, str: text, x, y, width: text.length * cw, height: h }]
  const out: TextItem[] = []
  let cx = x
  for (const w of text.split(' ')) {
    if (split === 'word') out.push({ page, str: w, x: cx, y, width: w.length * cw, height: h })
    else for (let i = 0; i < w.length; i++) out.push({ page, str: w[i]!, x: cx + i * cw, y, width: cw, height: h })
    cx += (w.length + 1) * cw
  }
  return out
}

interface PageSpec {
  margin?: Record<number, string>
  start?: Record<number, string>
  split?: Split
  /** Distancia entre el número del margen y el cuerpo. */
  gap?: number
  marginSide?: 'left' | 'right'
  lines?: number
}

function page(n: number, o: PageSpec = {}): TextItem[] {
  const split = o.split ?? 'line'
  const items: TextItem[] = [
    { page: n, str: 'ORDINATIO II, DIST. 3', x: 220, y: 20, width: 160, height: 10 },
    { page: n, str: String(100 + n), x: 295, y: 770, width: 10, height: 10 },
  ]
  const text = WORDS.join(' ')
  for (let i = 0; i < (o.lines ?? 30); i++) {
    const y = 60 + i * 22
    const indent = i % 7 === 0 ? 20 : 0
    const t = o.start?.[i] ? `${o.start[i]} ${text}` : text
    items.push(...bodyLine(n, 100 + indent, y, t, split))
    const m = o.margin?.[i]
    if (m) {
      const gap = o.gap ?? 22
      const w = m.length * 5
      const x = o.marginSide === 'right' ? 100 + text.length * 5 + gap : 100 - gap - w
      items.push(...bodyLine(n, x, y, m, split === 'char' ? 'char' : 'line'))
    }
  }
  return items
}

function start() {
  return addAnchor(createMap([ordinatio, stephanus, bekker, paragraphs]), { scheme: 'ordinatio', page: 1, y: 0, set: { liber: 'II', dist: '3', q: '1', n: '28' }, origin: 'manual' })
}

for (const split of ['word', 'char'] as const) {
  test(`texto partido ${split === 'word' ? 'por palabras' : 'por letras'} (OCR): margen, principio de línea y encabezados`, () => {
    const items = [...page(1, { split, margin: { 2: '29', 15: '30' } }), ...page(2, { split, start: { 4: '(31)', 20: '(32)' } })]
    const c = detect(start(), 'ordinatio', boxes(2), items)
    expect(c.map((x) => [x.where, x.text, x.status])).toEqual([
      ['margin', 'II d. 3 q. 1 n. 29', 'ok'],
      ['margin', 'II d. 3 q. 1 n. 30', 'ok'],
      ['lineStart', 'II d. 3 q. 1 n. 31', 'ok'],
      ['lineStart', 'II d. 3 q. 1 n. 32', 'ok'],
    ])
  })
}

test('número del margen pegado a la línea, en una de cada cinco líneas', () => {
  const margin: Record<number, string> = {}
  for (let i = 0; i < 30; i += 5) margin[i] = String(29 + i / 5)
  const c = detect(start(), 'ordinatio', boxes(1), page(1, { margin, gap: 3, split: 'word' }))
  expect(c.map((x) => x.ref.n)).toEqual(['29', '30', '31', '32', '33', '34'])
  expect(c.every((x) => x.where === 'margin' && x.status === 'ok')).toBe(true)
})

test('una marca del margen junto a la primera línea del texto cuenta aunque esté en la franja de cabecera', () => {
  const items = page(1, { margin: { 10: '30' } })
  // Primera línea del cuerpo muy arriba (hoja recortada), con su marca.
  items.push(...bodyLine(1, 100, 30, WORDS.join(' '), 'line'), { page: 1, str: '29', x: 70, y: 30, width: 10, height: 10 })
  const c = detect(start(), 'ordinatio', boxes(1), items)
  expect(c.map((x) => x.found)).toEqual(['29', '30'])
})

test('número suelto con punto al principio del párrafo; en letra pequeña (notas) no cuenta', () => {
  const items = page(1, { start: { 3: '29.', 12: '30.' } })
  items.push({ page: 1, str: '31. Cf. Aristoteles, Metaph. IV', x: 100, y: 720, width: 150, height: 7 })
  const c = detect(start(), 'ordinatio', boxes(1), items)
  expect(c.map((x) => [x.where, x.found])).toEqual([['lineStart', '29.'], ['lineStart', '30.']])
})

/** Hoja a dos columnas: cada columna con sus líneas y sus marcas al principio de línea. */
function twoColumns(n: number, left: Record<number, string>, right: Record<number, string>): TextItem[] {
  const items: TextItem[] = []
  const t = 'quod ista ratio non concludit'
  for (let i = 0; i < 30; i++) {
    const y = 60 + i * 22
    items.push(...bodyLine(n, 60, y, left[i] ? `${left[i]} ${t}` : t, 'word'))
    items.push(...bodyLine(n, 330, y + 3, right[i] ? `${right[i]} ${t}` : t, 'word'))
  }
  return items
}

test('hojas a dos columnas: primero la izquierda, luego la derecha', () => {
  const items = [...twoColumns(1, { 2: '(29)', 20: '(30)' }, { 5: '(31)', 25: '(32)' }), ...twoColumns(2, { 1: '(33)' }, {})]
  const r = detectWithReport(start(), 'ordinatio', boxes(2), items)
  expect(r.candidates.map((x) => [x.page, x.column, x.ref.n, x.status])).toEqual([
    [1, 0, '29', 'ok'], [1, 0, '30', 'ok'], [1, 1, '31', 'ok'], [1, 1, '32', 'ok'], [2, 0, '33', 'ok'],
  ])
  expect(r.report.twoColumnPages).toBe(2)
  // La columna cuenta al citar: lo que está arriba en la derecha va después que lo de abajo en la izquierda.
  const m = acceptCandidates(start(), r.candidates)
  expect(refAt(m, 'ordinatio', { page: 1, y: 0.1, column: 1 }).n).toBe('30')
})

test('tras un hueco de muchas hojas sin marcas, el texto sigue si siguen las marcas', () => {
  const items = [
    ...page(1, { margin: { 2: '29', 20: '30' } }),
    ...page(2, { margin: { 5: '31' } }),
    // 40 hojas sin texto (láminas, o sin OCR), y sigue.
    ...page(45, { margin: { 3: '32', 15: '33' } }),
    ...page(46, { margin: { 8: '34' } }),
  ]
  const c = detect(start(), 'ordinatio', boxes(46), items)
  expect(c.map((x) => [x.ref.n, x.status])).toEqual([['29', 'ok'], ['30', 'ok'], ['31', 'ok'], ['32', 'ok'], ['33', 'ok'], ['34', 'ok']])
})

test('el comienzo marcado lejos de la primera marca no vuelve todo sospechoso', () => {
  // El comienzo, marcado en la hoja 1; el texto con marcas empieza en la 30.
  const m = markStart(createMap([ordinatio]), 'ordinatio', { page: 1, y: 0 }, { liber: 'II', dist: '3' })
  const items = [...page(30, { start: { 2: '(1)', 10: '(2)', 20: '(3)' } }), ...page(31, { start: { 4: '(4)' } })]
  const c = detect(m, 'ordinatio', boxes(31), items)
  expect(c.map((x) => [x.ref.n, x.status])).toEqual([['1', 'ok'], ['2', 'ok'], ['3', 'ok'], ['4', 'ok']])
})

test('Bekker: página y columna, números de línea en el margen, y la columna b sola', () => {
  const margin = { 0: '1094a', 5: '5', 10: '10', 15: 'b', 20: '5', 25: '10' }
  const c = detect(createMap([bekker]), 'bekker', boxes(1), page(1, { margin }))
  expect(c.map((x) => x.text)).toEqual(['1094a', '1094a5', '1094a10', '1094b', '1094b5', '1094b10'])
  expect(c.every((x) => x.status === 'ok')).toBe(true)
})

test('Bekker y Stephanus entre paréntesis a media línea', () => {
  const items = page(1)
  items.push(...bodyLine(1, 100, 60 + 5 * 22, 'como dice el filósofo (1094a5) en la Ética', 'line'))
  items.push(...bodyLine(1, 100, 60 + 9 * 22, 'y luego (1094b2) lo repite', 'line'))
  const c = detect(createMap([bekker]), 'bekker', boxes(1), items)
  expect(c.map((x) => [x.where, x.text])).toEqual([['inline', '1094a5'], ['inline', '1094b2']])
})

test('parágrafos: «§ 3», «4.» al principio del párrafo y «[5]»', () => {
  const items = page(1, { start: { 2: '§ 3', 10: '4.', 20: '[5]' } })
  const c = detect(createMap([paragraphs]), 'paragraphs', boxes(1), items)
  expect(c.map((x) => x.text)).toEqual(['§ 3', '§ 4', '§ 5'])
})

test('un ancla a mano manda sobre una detectada en la misma línea', () => {
  let m = start()
  m = addAnchor(m, { scheme: 'ordinatio', page: 2, y: 0.5, set: { n: '31' }, origin: 'detected' })
  m = addAnchor(m, { scheme: 'ordinatio', page: 2, y: 0.51, set: { n: '30' }, origin: 'manual' })
  expect(refAt(m, 'ordinatio', { page: 2, y: 0.6 }).n).toBe('30')
  // Una detectada en otra línea sí cuenta.
  m = addAnchor(m, { scheme: 'ordinatio', page: 2, y: 0.7, set: { n: '31' }, origin: 'detected' })
  expect(refAt(m, 'ordinatio', { page: 2, y: 0.8 }).n).toBe('31')
  // Aceptar candidatos tapados por un ancla a mano no los añade.
  const c = detect(start(), 'ordinatio', boxes(1), page(1, { margin: { 2: '29', 15: '30' } }))
  const manual = addAnchor(start(), { scheme: 'ordinatio', page: 1, y: c[1]!.y + 0.01, set: { n: '35' }, origin: 'manual' })
  const after = acceptCandidates(manual, c)
  expect(after.anchors.filter((a) => a.origin === 'detected').map((a) => a.set.n)).toEqual(['29'])
  expect(clearDetected(after).anchors.every((a) => a.origin === 'manual')).toBe(true)
})

test('fin del texto con markEnd: lo que sigue no se detecta', () => {
  let m = markStart(createMap([stephanus]), 'stephanus', { page: 1, y: 0 }, { book: 'I' })
  m = markEnd(m, 'stephanus', { page: 2, y: 0 })
  const c = detect(m, 'stephanus', boxes(2), [...page(1, { margin: { 2: '327a', 10: 'b' } }), ...page(2, { margin: { 5: 'c' } })])
  expect(c.map((x) => x.text)).toEqual(['I, 327a', 'I, 327b'])
  expect(validateMap(m)).toEqual([])
})

test('informe: PDF sin texto, sin marcas del esquema (con sugerencia) y marcas fuera del texto', () => {
  const none = detectWithReport(start(), 'ordinatio', boxes(3), [])
  expect(none.report).toMatchObject({ problem: 'no-text', pagesWithText: 0, found: 0 })
  expect(none.report.message).toMatch(/OCR/)

  const plato = [...page(1, { margin: { 2: '327a', 10: 'b', 20: 'c' } }), ...page(2, { margin: { 5: 'd', 15: 'e', 25: '328a' } })]
  const wrong = detectWithReport(start(), 'ordinatio', boxes(2), plato)
  expect(wrong.report.problem).toBe('no-marks')
  expect(wrong.report.otherSchemes?.[0]).toMatchObject({ id: 'stephanus', found: 6 })
  expect(wrong.report.message).toMatch(/Stephanus/)
  expect(guessScheme(builtinSchemes, boxes(2), plato)[0]!.id).toBe('stephanus')

  const late = markStart(createMap([stephanus]), 'stephanus', { page: 5, y: 0 })
  const outside = detectWithReport(late, 'stephanus', boxes(2), plato)
  expect(outside.report).toMatchObject({ problem: 'outside-text', found: 6, outsideText: 6 })

  const fine = detectWithReport(createMap([stephanus]), 'stephanus', boxes(2), plato)
  expect(fine.report.problem).toBeUndefined()
})

test('el texto preparado sirve para detectar varias veces', () => {
  const plato = page(1, { margin: { 2: '327a', 10: 'b' } })
  const t = prepareText(boxes(1), plato)
  expect(detect(createMap([stephanus]), 'stephanus', t).length).toBe(2)
  expect(guessScheme(builtinSchemes, t)[0]!.id).toBe('stephanus')
})

test('un PDF largo (600 hojas, miles de marcas) se detecta rápido', () => {
  const items: TextItem[] = []
  const margin = { 0: '', 5: '5', 10: '10', 15: '', 20: '5', 25: '10' }
  for (let p = 1; p <= 600; p++) {
    const pg = 1000 + p
    items.push(...page(p, { margin: { ...margin, 0: `${pg}a`, 15: 'b' } }))
  }
  const t0 = performance.now()
  const c = detect(createMap([bekker]), 'bekker', boxes(600), items)
  expect(performance.now() - t0).toBeLessThan(10_000)
  expect(c.filter((x) => x.status === 'ok').length).toBe(3600)
}, 30_000)

test('esquemas como datos: los incluidos son válidos y uno inválido se explica', () => {
  for (const s of builtinSchemes) expect(validateScheme(s)).toEqual([])
  expect(builtinSchemes.map((s) => [s.id, s.version])).toEqual([
    ['ordinatio', '1'], ['sententiae', '1'], ['summa', '1'], ['stephanus', '1'], ['bekker', '1'], ['kant-krv', '1'], ['kant-aa', '1'], ['paragraphs', '1'],
  ])
  // Un esquema propio, como llegaría en un JSON.
  const json = JSON.parse(JSON.stringify({ id: 'summa', name: 'Tomás, Summa', levels: [{ key: 'pars', values: ['I', 'I-II', 'II-II', 'III'] }, { key: 'q', label: 'q.', values: 'arabic' }, { key: 'a', label: 'a.', values: 'arabic' }], markers: [{ pattern: String.raw`a\.\s*(?<a>\d+)` }] }))
  expect(loadScheme(json).id).toBe('summa')
  expect(validateScheme({ id: 'x', name: 'X', levels: [{ key: 'n', values: 'griego' }], markers: [{ pattern: '(?<m>\\d+)' }, { pattern: '(' }] })).toEqual([
    '«x.n»: valores desconocidos ("griego").',
    'El patrón de «x» usa un nivel que no existe: «m».',
    'Patrón inválido en «x»: (',
  ])
  expect(() => loadScheme({ id: 'y' })).toThrow(/Esquema inválido/)
})

test('de punta a punta con pdf.js: hojas giradas y texto escrito palabra por palabra', async () => {
  const texts = (marks: Record<number, string>): PdfText[] => {
    const out: PdfText[] = []
    for (let i = 0; i < 30; i++) {
      const y = 70 + i * 22
      let x = 100
      for (const w of WORDS) { out.push({ x, y, size: 10, str: w }); x += w.length * 5.5 + 3 }
      if (marks[i]) out.push({ x: 60, y, size: 10, str: marks[i]! })
    }
    return out
  }
  const pdf = makePdf([
    { rotate: 90, texts: texts({ 2: '29', 15: '30' }) },
    { rotate: 270, texts: texts({ 4: '31' }) },
    { rotate: 0, texts: texts({ 20: '32' }) },
  ])
  const { boxes: b, items } = await pdfItems(pdf)
  expect(b.map((x) => [x.width, x.height])).toEqual([[600, 800], [600, 800], [600, 800]])
  const c = detect(start(), 'ordinatio', b, items)
  expect(c.map((x) => [x.page, x.ref.n, x.status])).toEqual([[1, '29', 'ok'], [1, '30', 'ok'], [2, '31', 'ok'], [3, '32', 'ok']])
})
