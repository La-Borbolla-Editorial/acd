// Crear, validar y modificar un mapa canónico.

import { FORMAT, type Anchor, type CanonMap, type Level, type Position, type Scheme } from './types.js'
import { levelNormalize, levelValid } from './values.js'

export function createMap(schemes: Scheme[], pdf?: CanonMap['pdf']): CanonMap {
  return { format: FORMAT, ...(pdf ? { pdf } : {}), schemes, anchors: [] }
}

export function getScheme(map: Pick<CanonMap, 'schemes'>, id: string): Scheme {
  const s = map.schemes.find((x) => x.id === id)
  if (!s) throw new Error(`El mapa no tiene el esquema «${id}».`)
  return s
}

const VALUE_KINDS = ['arabic', 'roman', 'ROMAN', 'text']

function isValidKind(kind: unknown, v: string): boolean {
  const known = (typeof kind === 'string' && VALUE_KINDS.includes(kind)) || Array.isArray(kind)
  return known && levelValid({ values: kind as Level['values'] }, v)
}

/** Errores de un esquema, en castellano; lista vacía si es válido. */
export function validateScheme(scheme: unknown): string[] {
  const s = scheme as Partial<Scheme> | null
  if (!s || typeof s !== 'object' || Array.isArray(s)) return ['El esquema no es un objeto.']
  const id = typeof s.id === 'string' && s.id.trim() ? s.id : null
  const errors: string[] = []
  if (!id) errors.push('El esquema no tiene «id».')
  const name = id ?? '?'
  if (typeof s.name !== 'string' || !s.name.trim()) errors.push(`El esquema «${name}» no tiene nombre.`)
  if (s.version !== undefined && typeof s.version !== 'string') errors.push(`«${name}»: la versión debe ser un texto.`)
  if (!Array.isArray(s.levels) || s.levels.length === 0) return [...errors, `El esquema «${name}» no tiene niveles.`]
  const keys: string[] = []
  s.levels.forEach((l, i) => {
    if (!l || typeof l.key !== 'string' || !l.key) { errors.push(`«${name}»: el nivel ${i + 1} no tiene clave.`); return }
    keys.push(l.key)
    const v = l.values as unknown
    const okValues = (typeof v === 'string' && VALUE_KINDS.includes(v)) || (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string'))
    if (!okValues) errors.push(`«${name}.${l.key}»: valores desconocidos (${JSON.stringify(v)}).`)
  })
  if (new Set(keys).size !== keys.length) errors.push(`El esquema «${name}» repite claves de nivel.`)
  s.levels.forEach((l, i) => {
    if (!l?.key) return
    if (l.resetOn && keys.indexOf(l.resetOn) < 0) errors.push(`«${name}.${l.key}» se reinicia con un nivel que no existe: «${l.resetOn}».`)
    else if (l.resetOn && keys.indexOf(l.resetOn) >= i) errors.push(`«${name}.${l.key}» solo puede reiniciarse con un nivel superior.`)
    if (l.interpolate && l.values === 'text') errors.push(`«${name}.${l.key}» no se puede interpolar: es texto libre.`)
    for (const [k, v] of Object.entries(l.special ?? {})) {
      if (!k.trim()) errors.push(`«${name}.${l.key}»: un valor especial está vacío.`)
      if (typeof v !== 'string' || !isValidKind(l.values, v)) errors.push(`«${name}.${l.key}»: el especial «${k}» cuenta como «${String(v)}», que no es un valor del nivel.`)
    }
  })
  const places = ['margin', 'inline', 'lineStart', 'inlineParen', 'lineStartBare']
  for (const mk of s.markers ?? []) {
    let re: RegExp | null = null
    try { re = new RegExp(mk.pattern, 'u') } catch { errors.push(`Patrón inválido en «${name}»: ${mk.pattern}`) }
    // Los grupos con nombre deben ser claves de nivel; sin ninguno, la marca no fija nada.
    const groups = [...(mk.pattern ?? '').matchAll(/\(\?<([A-Za-z_]\w*)>/g)].map((m) => m[1]!)
    if (re && groups.length === 0) errors.push(`El patrón «${mk.pattern}» de «${name}» no tiene grupos con nombre.`)
    for (const g of groups) if (!keys.includes(g)) errors.push(`El patrón de «${name}» usa un nivel que no existe: «${g}».`)
    for (const w of mk.where ?? []) if (!places.includes(w)) errors.push(`«${name}»: lugar de marca desconocido «${w}».`)
  }
  for (const h of s.headings ?? []) {
    if (!keys.includes(h.level)) errors.push(`Un encabezado de «${name}» usa un nivel que no existe: «${h.level}».`)
    try { new RegExp(h.pattern, 'iu') } catch { errors.push(`Patrón de encabezado inválido en «${name}»: ${h.pattern}`) }
    if (h.where !== undefined && h.where !== 'heading' && h.where !== 'paragraph') errors.push(`«${name}»: lugar de encabezado desconocido «${String(h.where)}».`)
    for (const [k, v] of Object.entries(h.set ?? {})) {
      const l = s.levels.find((x) => x?.key === k)
      if (!l) errors.push(`Un encabezado de «${name}» fija un nivel que no existe: «${k}».`)
      else if (!levelValid(l, v)) errors.push(`Un encabezado de «${name}» fija «${v}», que no es un valor de «${k}».`)
    }
  }
  return errors
}

/**
 * Lee un esquema escrito como datos (un JSON descargado, un archivo del
 * proyecto). Lanza un error con todos los problemas si no es válido.
 */
export function loadScheme(data: unknown): Scheme {
  const errors = validateScheme(data)
  if (errors.length) throw new Error(`Esquema inválido:\n${errors.join('\n')}`)
  return data as Scheme
}

/** Errores del mapa, en castellano; lista vacía si es válido. */
export function validateMap(map: unknown): string[] {
  const errors: string[] = []
  const m = map as Partial<CanonMap> | null
  if (!m || typeof m !== 'object') return ['El mapa no es un objeto.']
  if (m.format !== FORMAT) errors.push(`Formato desconocido: «${String(m.format)}» (se espera «${FORMAT}»).`)
  if (!Array.isArray(m.schemes)) return [...errors, 'Falta la lista de esquemas.']
  if (!Array.isArray(m.anchors)) return [...errors, 'Falta la lista de anclas.']
  const ids = new Set<string>()
  for (const s of m.schemes) {
    if (ids.has(s?.id)) errors.push(`Esquema repetido: «${s.id}».`)
    ids.add(s?.id)
    errors.push(...validateScheme(s))
  }
  m.anchors.forEach((a, i) => {
    const where = `Ancla ${i + 1}`
    const s = m.schemes!.find((x) => x?.id === a.scheme)
    if (!s) return errors.push(`${where}: esquema desconocido «${a.scheme}».`)
    if (!Number.isInteger(a.page) || a.page < 1) errors.push(`${where}: hoja inválida.`)
    if (typeof a.y !== 'number' || a.y < 0 || a.y > 1) errors.push(`${where}: la altura debe ir de 0 a 1.`)
    if (a.column !== undefined && (!Number.isInteger(a.column) || a.column < 0)) errors.push(`${where}: columna inválida.`)
    if (a.origin !== 'manual' && a.origin !== 'detected') errors.push(`${where}: origen desconocido «${String(a.origin)}».`)
    if (a.stop && Object.keys(a.set ?? {}).length) errors.push(`${where}: un fin del texto no fija valores.`)
    for (const [k, v] of Object.entries(a.set ?? {})) {
      const l = s.levels.find((x) => x.key === k)
      if (!l) errors.push(`${where}: nivel desconocido «${k}».`)
      else if (v !== '' && !levelValid(l, v)) errors.push(`${where}: «${v}» no es un valor válido de «${k}».`)
    }
  })
  return errors
}

let counter = 0
function newId(): string {
  counter += 1
  return `a${Date.now().toString(36)}${counter.toString(36)}`
}

/** Añade un ancla normalizando sus valores («ii» → «II»). Lanza si algún valor no vale. */
export function addAnchor(map: CanonMap, anchor: Omit<Anchor, 'id'> & { id?: string }): CanonMap {
  const s = getScheme(map, anchor.scheme)
  const set: Record<string, string> = {}
  for (const [k, v] of Object.entries(anchor.set)) {
    const l = s.levels.find((x) => x.key === k)
    if (!l) throw new Error(`El esquema «${s.id}» no tiene el nivel «${k}».`)
    const n = v === '' ? '' : levelNormalize(l, v)
    if (n === null) throw new Error(`«${v}» no es un valor válido de «${k}».`)
    set[k] = n
  }
  return { ...map, anchors: [...map.anchors, { ...anchor, id: anchor.id ?? newId(), set }] }
}

export function removeAnchor(map: CanonMap, id: string): CanonMap {
  return { ...map, anchors: map.anchors.filter((a) => a.id !== id) }
}

export function updateAnchor(map: CanonMap, id: string, patch: Partial<Omit<Anchor, 'id'>>): CanonMap {
  return { ...map, anchors: map.anchors.map((a) => (a.id === id ? { ...a, ...patch } : a)) }
}

/** Marca el comienzo del texto canónico: la detección empieza aquí (se salta el estudio introductorio). */
export function markStart(map: CanonMap, schemeId: string, pos: Position, set: Record<string, string> = {}): CanonMap {
  return addAnchor(map, { scheme: schemeId, ...pos, set, origin: 'manual' })
}

/** Marca el fin del texto canónico (notas, índices): desde aquí no rige nada ni se detecta, hasta el ancla siguiente. */
export function markEnd(map: CanonMap, schemeId: string, pos: Position): CanonMap {
  return addAnchor(map, { scheme: schemeId, ...pos, set: {}, origin: 'manual', stop: true })
}

/** Quita las anclas detectadas (de un esquema, o de todos), para volver a detectar desde lo marcado a mano. */
export function clearDetected(map: CanonMap, schemeId?: string): CanonMap {
  return { ...map, anchors: map.anchors.filter((a) => a.origin === 'manual' || (schemeId !== undefined && a.scheme !== schemeId)) }
}
