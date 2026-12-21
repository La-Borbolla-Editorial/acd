// Adaptador para pdf.js sin depender de él: basta la forma de lo que devuelve
// `page.getTextContent()` y el tamaño de la hoja (`page.view`), o mejor el
// viewport a escala 1 (`page.getViewport({ scale: 1 })`), que tiene en cuenta
// las hojas giradas (/Rotate), frecuentes en escaneos.

import type { PageBox, TextItem } from './detect.js'

/** Lo que importa de un elemento de `getTextContent().items` en pdf.js. */
export interface PdfjsTextItem {
  str: string
  /** Matriz [a, b, c, d, e, f]: (e, f) es el origen de la línea base, con origen ABAJO a la izquierda. */
  transform: number[]
  width: number
  height: number
}

/** Lo que importa de `page.getViewport({ scale: 1 })`. */
export interface PdfjsViewport {
  width: number
  height: number
  /** Matriz del espacio del PDF a la hoja vista, con origen ARRIBA a la izquierda. */
  transform: number[]
}

function mul(m: number[], n: number[]): number[] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = m
  const [A = 1, B = 0, C = 0, D = 1, E = 0, F = 0] = n
  return [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f]
}

/**
 * Convierte el texto de una hoja de pdf.js a fragmentos con origen arriba a la
 * izquierda. `view` es `page.view`: [x0, y0, x1, y1] en unidades del PDF. Con
 * `viewport` (a escala 1) se respeta el giro de la hoja; sin él, se supone sin giro.
 * El texto que no queda horizontal en la hoja vista (rótulos verticales) se omite.
 */
export function fromPdfjs(
  page: number,
  view: number[],
  items: (PdfjsTextItem | { type: string })[],
  viewport?: PdfjsViewport,
): { box: PageBox; items: TextItem[] } {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = view
  const vt = viewport?.transform ?? [1, 0, 0, -1, -x0, y1]
  const box: PageBox = viewport ? { page, width: viewport.width, height: viewport.height } : { page, width: x1 - x0, height: y1 - y0 }
  const scale = viewport ? Math.hypot(vt[0] ?? 0, vt[1] ?? 0) || 1 : 1
  const out: TextItem[] = []
  for (const it of items) {
    if (!('str' in it)) continue // marcadores de contenido
    const t = it.transform
    const m = mul(vt, t)
    // Dirección del texto en la hoja vista: debe ir de izquierda a derecha.
    const dx = m[0] ?? 0
    const dy = m[1] ?? 0
    if (Math.abs(dy) > Math.abs(dx) * 0.2 || dx <= 0) {
      if (viewport) continue
    }
    const h = (it.height || Math.hypot(t[2] ?? 0, t[3] ?? 0)) * scale
    out.push({ page, str: it.str, x: m[4] ?? 0, y: (m[5] ?? 0) - h, width: it.width * scale, height: h })
  }
  return { box, items: out }
}
