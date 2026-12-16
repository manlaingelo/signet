import { PDFDocument, StandardFonts, rgb, type PDFImage } from 'pdf-lib'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { loadImg, type Kind } from './marks'

export type PageInfo = { W: number; H: number; x0: number; y0: number; rot: number }
export type Placed = {
  id: number; k: Kind; src: string; r: number; pi: number
  x: number; y: number; w: number; h: number
}

// pdfjs touches browser globals at import time, so it must never load during SSR.
export async function loadPdfjs() {
  const lib = await import('pdfjs-dist')
  lib.GlobalWorkerOptions.workerSrc = workerUrl
  return lib
}

export async function sampleDoc() {
  const pd = await PDFDocument.create()
  const f = await pd.embedFont(StandardFonts.TimesRoman), fb = await pd.embedFont(StandardFonts.TimesRomanBold)
  const p = pd.addPage([595.28, 841.89]), ink = rgb(0.07, 0.08, 0.1), grey = rgb(0.45, 0.47, 0.52)
  let y = 770
  const t = (s: string, x: number, size: number, font = f, color = ink) => p.drawText(s, { x, y, size, font, color })
  const wrap = (s: string, x: number, w: number, sz: number) => {
    let line = ''
    for (const wd of s.split(' ')) {
      const next = line ? `${line} ${wd}` : wd
      if (f.widthOfTextAtSize(next, sz) > w) {
        t(line, x, sz)
        y -= sz * 1.45
        line = wd
      } else line = next
    }
    if (line) {
      t(line, x, sz)
      y -= sz * 1.45
    }
  }
  t('SERVICE AGREEMENT No. 2026/118', 60, 17, fb); y -= 22
  t('Ulaanbaatar', 60, 11, f, grey); y -= 36
  wrap('This agreement is made between Steppe Retail LLC (the Client) and Orkhon Systems LLC (the Provider).', 60, 475, 11.5); y -= 8
  const clauses = [
    ['1. Subject.', "The Provider will carry out monthly maintenance of the Client's point-of-sale terminals at the locations listed in Annex 1."],
    ['2. Term.', "This agreement runs from 1 January 2027 to 31 December 2027 and renews for one year unless either party gives 30 days' written notice."],
    ['3. Fees.', 'The Client pays 1,200,000 MNT per month within 10 business days of receiving an invoice.'],
    ['4. Confidentiality.', "Each party keeps the other party's business information confidential during the term and for two years after it ends."],
    ['5. Disputes.', 'The parties will first try to settle any dispute by negotiation. Failing that, the courts of Mongolia have jurisdiction.'],
  ]
  for (const [h, b] of clauses) {
    t(h, 60, 11.5, fb); y -= 16
    wrap(b, 60, 475, 11.5); y -= 10
  }
  const col = (x: number, who: string, co: string) => {
    let yy = 300
    const tt = (s: string, size: number, font = f, color = ink) => p.drawText(s, { x, y: yy, size, font, color })
    tt(who, 12, fb); yy -= 20
    tt(co, 11); yy -= 46
    for (const lab of ['Name', 'Signature', 'Date']) {
      p.drawLine({ start: { x: x + 62, y: yy - 2 }, end: { x: x + 220, y: yy - 2 }, thickness: 0.6, color: grey })
      tt(lab, 10.5, f, grey); yy -= 46
    }
    tt('Stamp', 10.5, f, grey)
  }
  col(60, 'CLIENT', 'Steppe Retail LLC')
  col(318, 'PROVIDER', 'Orkhon Systems LLC')
  return pd.save()
}

export async function imageToPdf(file: File) {
  const u = URL.createObjectURL(file)
  let im: HTMLImageElement
  try {
    im = await loadImg(u)
  } finally {
    URL.revokeObjectURL(u)
  }
  const s = Math.min(1, 2200 / Math.max(im.naturalWidth, im.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(im.naturalWidth * s)
  c.height = Math.round(im.naturalHeight * s)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(im, 0, 0, c.width, c.height)
  const pd = await PDFDocument.create(), j = await pd.embedJpg(await jpeg(c))
  const W = 595.28, H = (W * c.height) / c.width
  pd.addPage([W, H]).drawImage(j, { x: 0, y: 0, width: W, height: H })
  return pd.save()
}

const jpeg = (c: HTMLCanvasElement) =>
  new Promise<Blob>((r, rej) => c.toBlob((b) => (b ? r(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.9)).then((b) =>
    b.arrayBuffer(),
  )

const PX_TO_PT = 0.75

// Lays the .docx out with docx-preview off-screen, then rasterizes each Word section into PDF pages.
// ponytail: pages are images (text not selectable) and a section taller than one page is sliced at
// the page height, which can cut a line in half; server-side LibreOffice conversion if fidelity matters.
export async function docxToPdf(file: File) {
  const [{ renderAsync }, { snapdom }] = await Promise.all([import('docx-preview'), import('@zumer/snapdom')])
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-100000px;top:0'
  document.body.append(host)
  try {
    await renderAsync(file, host, host, { inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false, useBase64URL: true })
    await document.fonts.ready
    const pd = await PDFDocument.create()
    for (const s of host.querySelectorAll<HTMLElement>('section.docx')) {
      const w = s.offsetWidth, total = s.offsetHeight, pageH = parseFloat(getComputedStyle(s).minHeight) || total
      const full = await snapdom.toCanvas(s, { scale: 2, backgroundColor: '#fff', embedFonts: true })
      const k = full.width / w
      for (let y = 0; y < total - 2; y += pageH) {
        const h = Math.min(pageH, total - y)
        const c = document.createElement('canvas')
        c.width = full.width
        c.height = Math.round(h * k)
        const g = c.getContext('2d')!
        g.fillStyle = '#fff'
        g.fillRect(0, 0, c.width, c.height)
        g.drawImage(full, 0, -Math.round(y * k))
        const img = await pd.embedJpg(await jpeg(c)), W = w * PX_TO_PT, H = pageH * PX_TO_PT
        pd.addPage([W, H]).drawImage(img, { x: 0, y: H - h * PX_TO_PT, width: W, height: h * PX_TO_PT })
      }
    }
    if (!pd.getPageCount()) throw new Error('the document has no pages')
    return pd.save()
  } finally {
    host.remove()
  }
}

// Marks are stored as page fractions from the top-left; PDF space is points from the bottom-left.
export async function signPdf(bytes: Uint8Array, info: PageInfo[], placed: Placed[]) {
  const pd = await PDFDocument.load(bytes, { ignoreEncryption: true }), pages = pd.getPages()
  const cache = new Map<string, PDFImage>()
  for (const it of placed) {
    const P = info[it.pi]
    let img = cache.get(it.src)
    if (!img) cache.set(it.src, (img = await pd.embedPng(it.src)))
    pages[it.pi].drawImage(img, {
      x: P.x0 + it.x * P.W,
      y: P.y0 + P.H - (it.y + it.h) * P.H,
      width: it.w * P.W,
      height: it.h * P.H,
    })
  }
  return pd.save()
}

export const safeName = (n: string) => n.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'document'

export function download(filename: string, data: Uint8Array) {
  const u = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = u
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(u), 5000)
}
