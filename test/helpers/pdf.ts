// PDFs mínimos para pruebas de punta a punta con pdf.js (sin derechos: texto inventado).

import type { PageBox, TextItem } from '../../src/index.js'
import { fromPdfjs } from '../../src/index.js'

export interface PdfText {
  x: number
  y: number
  size: number
  str: string
}

export interface PdfPage {
  width?: number
  height?: number
  /** Giro de la hoja (/Rotate). El texto se dibuja de modo que se lea derecho en la hoja vista. */
  rotate?: 0 | 90 | 180 | 270
  /** Coordenadas de la hoja VISTA, con origen arriba a la izquierda; `y` es la línea base. */
  texts: PdfText[]
}

function esc(s: string): string {
  return s.replace(/[\\()]/g, (c) => '\\' + c)
}

export function makePdf(pages: PdfPage[]): Uint8Array {
  const objs: string[] = []
  const add = (s: string) => { objs.push(s); return objs.length }
  const catalog = add('') // 1
  const pagesObj = add('') // 2
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const kids: number[] = []
  for (const pg of pages) {
    const rotate = pg.rotate ?? 0
    // Tamaño de la hoja vista; el MediaBox es el de la hoja sin girar.
    const vw = pg.width ?? 600
    const vh = pg.height ?? 800
    const W = rotate % 180 ? vh : vw
    const H = rotate % 180 ? vw : vh
    const ops = pg.texts.map((t) => {
      const m = matrix(rotate, vw, vh, t)
      return `BT /F1 1 Tf ${m.map((v) => v.toFixed(3)).join(' ')} Tm (${esc(t.str)}) Tj ET`
    }).join('\n')
    const content = add(`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`)
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Rotate ${rotate} /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`))
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

/**
 * Matriz de texto: el punto (u, v) de la hoja vista (origen arriba, v hacia
 * abajo, línea base) en el espacio del PDF, con el texto girado para que se
 * lea derecho. Inversa de la matriz del viewport de pdf.js a escala 1.
 */
function matrix(rotate: number, vw: number, vh: number, t: PdfText): number[] {
  const s = t.size
  const u = t.x
  const v = t.y
  switch (rotate) {
    case 90: return [0, s, -s, 0, v, u]
    case 180: return [-s, 0, 0, -s, vw - u, v]
    case 270: return [0, -s, s, 0, vh - v, vw - u]
    default: return [s, 0, 0, s, u, vh - v]
  }
}

/** Abre un PDF con pdf.js y devuelve hojas y fragmentos, como en Organon. */
export async function pdfItems(data: Uint8Array): Promise<{ boxes: PageBox[]; items: TextItem[] }> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await getDocument({ data, verbosity: 0 }).promise
  const boxes: PageBox[] = []
  const items: TextItem[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const r = fromPdfjs(n, page.view, (await page.getTextContent()).items, page.getViewport({ scale: 1 }))
    boxes.push(r.box)
    items.push(...r.items)
  }
  return { boxes, items }
}
