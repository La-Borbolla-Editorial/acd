// Esquemas escolásticos (Sentencias, Summa) y de Kant (A/B, Akademie).

import { expect, test } from 'vitest'
import {
  addAnchor, cite, createMap, detect, formatRange, formatRef, kantAa, kantKrv, parseRef, refAt, sententiae, summa,
  type PageBox, type TextItem,
} from '../src/index.js'

const W = 600
const H = 800
const BODY = 'quia sicut dicit Philosophus in libro de anima ratio non concludit propositum'

type Line = string | { text: string; heading?: boolean; margin?: string }

/**
 * Hoja sintética: cabecera, pie y una línea por entrada. Las líneas de cuerpo
 * van de borde a borde; los encabezados, centrados y más grandes; `margin`
 * pone una marca a la izquierda.
 */
function sheet(n: number, lines: Line[]): TextItem[] {
  const items: TextItem[] = [
    { page: n, str: 'CABECERA DE LA OBRA', x: 220, y: 20, width: 160, height: 10 },
    { page: n, str: String(100 + n), x: 295, y: 770, width: 10, height: 10 },
  ]
  // Relleno: cuerpo suficiente para que se reconozca la columna.
  const all: Line[] = [...lines]
  while (all.length < 28) all.push(BODY)
  all.forEach((l, i) => {
    const y = 60 + i * 24
    const o = typeof l === 'string' ? { text: l } : l
    if (o.heading) items.push({ page: n, str: o.text, x: 240, y, width: 120, height: 14 })
    else items.push({ page: n, str: o.text.length < 40 ? `${o.text} ${BODY}` : o.text, x: 100, y, width: 400, height: 10 })
    if (o.margin) items.push({ page: n, str: o.margin, x: 60, y, width: 24, height: 10 })
  })
  return items
}

const boxes = (n: number): PageBox[] => Array.from({ length: n }, (_, i) => ({ page: i + 1, width: W, height: H }))

// --- Sentencias -------------------------------------------------------------

test('Sentencias: citas con cuestión única, cuestiúncula y lugar del artículo', () => {
  expect(formatRef(sententiae, { liber: 'II', dist: '3', q: '1', a: '2', locus: 'ad', num: '3' })).toBe('II d. 3 q. 1 a. 2 ad 3')
  expect(formatRef(sententiae, { liber: 'I', dist: '17', q: 'un.', a: '1', locus: 'co.' })).toBe('I d. 17 q. un. a. 1 co.')
  expect(formatRef(sententiae, { liber: 'IV', dist: '49', q: '1', a: '2', qc: '3', locus: 's.c.', num: '1' })).toBe('IV d. 49 q. 1 a. 2 qc. 3 s.c. 1')
  expect(formatRange(sententiae, { liber: 'II', dist: '3', q: '1', a: '2', locus: 'arg.', num: '1' }, { liber: 'II', dist: '3', q: '1', a: '2', locus: 'arg.', num: '4' }))
    .toBe('II d. 3 q. 1 a. 2 arg. 1–4')
})

test('Sentencias: leer referencias escritas a mano', () => {
  expect(parseRef(sententiae, 'II d. 3 q. 1 a. 2 ad 3')).toEqual({ liber: 'II', dist: '3', q: '1', a: '2', locus: 'ad', num: '3' })
  expect(parseRef(sententiae, 'I d. 17 q. un a. 1 co.')).toEqual({ liber: 'I', dist: '17', q: 'un.', a: '1', locus: 'co.' })
  expect(parseRef(sententiae, 'a. 2 s.c. 1')).toEqual({ a: '2', locus: 's.c.', num: '1' })
  expect(parseRef(sententiae, 'prol. q. 1')).toEqual({ liber: 'prol.', q: '1' })
})

test('Sentencias: encabezados y frases del artículo, con «Praeterea» contado', () => {
  const items = [
    ...sheet(1, [
      { text: 'Distinctio III', heading: true },
      { text: 'Quaestio unica', heading: true },
      { text: 'Articulus I', heading: true },
      'Videtur quod angelus sit compositus ex materia et forma, quia omne quod est in genere',
      BODY,
      'Praeterea, quidquid recipit aliquid est in potentia ad illud; sed angelus recipit',
      'Sed contra est quod Dionysius dicit angelos esse immateriales et incorporeos',
      'Respondeo dicendum quod circa hoc diversi diversimode opinati sunt, sed melius',
      BODY,
      'Ad primum ergo dicendum quod non omne quod est in genere habet materiam',
      'Ad secundum dicendum quod recipere dicitur multipliciter, et non semper ratione',
    ]),
    ...sheet(2, [
      { text: 'Articulus II', heading: true },
      'Videtur quod in angelis sit compositio ex esse et quod est, quia Boethius dicit',
      'Ad hoc dicendum quod, ut supra dictum est, non est eadem ratio in omnibus',
    ]),
  ]
  const map = addAnchor(createMap([sententiae]), { scheme: 'sententiae', page: 1, y: 0, set: { liber: 'II' }, origin: 'manual' })
  const c = detect(map, 'sententiae', boxes(2), items)
  expect(c.map((x) => [x.page, x.text, x.status])).toEqual([
    [1, 'II d. 3', 'ok'],
    [1, 'II d. 3 q. un.', 'ok'],
    [1, 'II d. 3 q. un. a. 1', 'ok'],
    [1, 'II d. 3 q. un. a. 1 arg. 1', 'ok'],
    [1, 'II d. 3 q. un. a. 1 arg. 2', 'ok'],
    [1, 'II d. 3 q. un. a. 1 s.c. 1', 'ok'],
    [1, 'II d. 3 q. un. a. 1 co.', 'ok'],
    [1, 'II d. 3 q. un. a. 1 ad 1', 'ok'],
    [1, 'II d. 3 q. un. a. 1 ad 2', 'ok'],
    [2, 'II d. 3 q. un. a. 2', 'ok'],
    // «Ad hoc dicendum» no es una respuesta numerada.
    [2, 'II d. 3 q. un. a. 2 arg. 1', 'ok'],
  ])
})

test('Sentencias: una frase a media oración (en minúscula) o un «Praeterea» en la respuesta no cuentan', () => {
  const items = sheet(1, [
    { text: 'Articulus I', heading: true },
    'Respondeo dicendum quod circa hoc diversi diversimode opinati sunt, sed melius',
    'praeterea quidam dicunt quod angelus est compositus, sed hoc non videtur verum',
    'Praeterea, hoc idem patet ex dictis Augustini in libro de Genesi ad litteram',
    'ad primum autem modum dicendi respondendum est quod non sequitur propositum',
  ])
  const map = addAnchor(createMap([sententiae]), { scheme: 'sententiae', page: 1, y: 0, set: { liber: 'II', dist: '3', q: '1' }, origin: 'manual' })
  expect(detect(map, 'sententiae', boxes(1), items).map((x) => x.text)).toEqual(['II d. 3 q. 1 a. 1', 'II d. 3 q. 1 a. 1 co.'])
})

// --- Summa -------------------------------------------------------------------

test('Summa: citas y lectura', () => {
  expect(formatRef(summa, { pars: 'I-II', q: '90', a: '4', locus: 'ad', num: '2' })).toBe('I-II q. 90 a. 4 ad 2')
  expect(parseRef(summa, 'II-II q. 23 a. 1 s.c.')).toEqual({ pars: 'II-II', q: '23', a: '1', locus: 's.c.' })
  expect(parseRef(summa, 'I q. 2 a. 3 co.')).toEqual({ pars: 'I', q: '2', a: '3', locus: 'co.' })
})

test('Summa: parte, cuestión y «Ad secundum sic proceditur», que abre el artículo 2', () => {
  const items = sheet(1, [
    { text: 'Prima Secundae', heading: true },
    { text: 'Quaestio 90', heading: true },
    'Ad primum sic proceditur. Videtur quod lex non sit aliquid rationis. Dicit enim',
    'Praeterea, in ratione non est nisi potentia, habitus et actus; sed lex non est',
    'Sed contra est quod ad legem pertinet praecipere et prohibere, sed rationis',
    'Respondeo dicendum quod lex quaedam regula est et mensura actuum, secundum',
    'Ad primum ergo dicendum quod, cum lex sit regula quaedam et mensura, dicitur',
    'Ad secundum sic proceditur. Videtur quod lex non ordinetur semper ad bonum',
  ])
  const c = detect(createMap([summa]), 'summa', boxes(1), items)
  expect(c.map((x) => x.text)).toEqual([
    'I-II',
    'I-II q. 90',
    'I-II q. 90 a. 1 arg. 1',
    'I-II q. 90 a. 1 arg. 2',
    'I-II q. 90 a. 1 s.c. 1',
    'I-II q. 90 a. 1 co.',
    'I-II q. 90 a. 1 ad 1',
    'I-II q. 90 a. 2 arg. 1',
  ])
})

test('Summa: traducción inglesa (Dominican Fathers)', () => {
  const items = sheet(1, [
    { text: 'Article 3', heading: true },
    'Objection 1: It would seem that God does not exist; because if one of two',
    'Objection 2: Further, it is superfluous to suppose that what can be accounted',
    'On the contrary, It is said in the person of God: I am Who am. (Exodus iii)',
    'I answer that, The existence of God can be proved in five ways. The first',
    'Reply to Objection 1: As Augustine says: Since God is the highest good, He',
  ])
  const map = addAnchor(createMap([summa]), { scheme: 'summa', page: 1, y: 0, set: { pars: 'I', q: '2' }, origin: 'manual' })
  expect(detect(map, 'summa', boxes(1), items).map((x) => x.text)).toEqual([
    'I q. 2 a. 3', 'I q. 2 a. 3 arg. 1', 'I q. 2 a. 3 arg. 2', 'I q. 2 a. 3 s.c. 1', 'I q. 2 a. 3 co.', 'I q. 2 a. 3 ad 1',
  ])
})

// --- Kant ------------------------------------------------------------------

test('KrV: A y B corren por separado; «A —» vacía A en un pasaje que solo está en B', () => {
  let map = createMap([kantKrv])
  map = addAnchor(map, { scheme: 'kant-krv', page: 10, y: 0.1, set: { a: '84', b: '116' }, origin: 'manual' })
  map = addAnchor(map, { scheme: 'kant-krv', page: 12, y: 0.5, set: parseRef(kantKrv, 'A — B 129')!, origin: 'manual' })
  map = addAnchor(map, { scheme: 'kant-krv', page: 30, y: 0.2, set: parseRef(kantKrv, 'A 130')!, origin: 'manual' })
  expect(formatRef(kantKrv, refAt(map, 'kant-krv', { page: 11, y: 0.5 }))).toBe('A 84/B 116')
  expect(formatRef(kantKrv, refAt(map, 'kant-krv', { page: 20, y: 0.5 }))).toBe('B 129')
  // A vuelve; B sigue la suya hasta que otra ancla diga otra cosa.
  expect(formatRef(kantKrv, refAt(map, 'kant-krv', { page: 31, y: 0.5 }))).toBe('A 130/B 129')
  expect(formatRef(kantKrv, map.anchors[1]!.set)).toBe('A —/B 129')
  expect(cite(map, 'kant-krv', { page: 11, y: 0.5 }, { page: 11, y: 0.6 })!.text).toBe('A 84/B 116')
  expect(parseRef(kantKrv, 'A 51/B 75')).toEqual({ a: '51', b: '75' })
  expect(parseRef(kantKrv, 'B 75')).toEqual({ b: '75' })
})

test('KrV: marcas «A 51», «B 75», «A 52/B 76» y «[B 77]» (no un 877 del OCR)', () => {
  const items = sheet(1, [
    { text: BODY, margin: 'A 51' },
    { text: BODY, margin: 'B 75' },
    BODY,
    { text: BODY, margin: 'A 52/B 76' },
    BODY,
    'por eso la intuición sin conceptos es ciega [B 77] y los conceptos sin intuiciones',
  ])
  const map = addAnchor(createMap([kantKrv]), { scheme: 'kant-krv', page: 1, y: 0, set: { a: '50', b: '74' }, origin: 'manual' })
  expect(detect(map, 'kant-krv', boxes(1), items).map((x) => [x.text, x.status])).toEqual([
    ['A 51/B 74', 'ok'],
    ['A 51/B 75', 'ok'],
    ['A 52/B 76', 'ok'],
    ['A 52/B 77', 'ok'],
  ])
})

test('Akademie: «AA 4:421.12», lectura y páginas al margen', () => {
  expect(formatRef(kantAa, { band: '4', page: '421', line: '12' })).toBe('AA 4:421.12')
  expect(parseRef(kantAa, 'AA 4:421')).toEqual({ band: '4', page: '421' })
  expect(parseRef(kantAa, 'AA 4:421.12')).toEqual({ band: '4', page: '421', line: '12' })
  const items = sheet(1, [
    { text: BODY, margin: 'IV:421' },
    BODY,
    { text: BODY, margin: '422' },
    'como dice en otro lugar [AA 423] la máxima debe poder valer como ley universal',
  ])
  const map = addAnchor(createMap([kantAa]), { scheme: 'kant-aa', page: 1, y: 0, set: { band: '4' }, origin: 'manual' })
  expect(detect(map, 'kant-aa', boxes(1), items).map((x) => x.text)).toEqual(['AA 4:421', 'AA 4:422', 'AA 4:423'])
})
