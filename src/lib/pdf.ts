import { PDFDocument, degrees, rgb, type PDFImage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import serifRegular from '../assets/fonts/pt-serif-regular.ttf?url'
import serifBold from '../assets/fonts/pt-serif-bold.ttf?url'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { loadImg, type Kind } from './marks'
import { paginate } from './paginate'

export type PageInfo = { W: number; H: number; x0: number; y0: number; rot: number }
export type Placed = {
  id: number; k: Kind; src: string; r: number; pi: number
  x: number; y: number; w: number; h: number
  rot: number // degrees clockwise, around the centre
}

// pdfjs touches browser globals at import time, so it must never load during SSR.
export async function loadPdfjs() {
  const lib = await import('pdfjs-dist')
  lib.GlobalWorkerOptions.workerSrc = workerUrl
  return lib
}

// pdf-lib's standard fonts are Latin-only, so the sample embeds subset PT Serif (Cyrillic incl. Ө Ү).
async function serif(pd: PDFDocument) {
  pd.registerFontkit(fontkit)
  const load = (u: string) => fetch(u).then((r) => r.arrayBuffer())
  const [reg, bold] = await Promise.all([load(serifRegular), load(serifBold)])
  return Promise.all([pd.embedFont(reg, { subset: true }), pd.embedFont(bold, { subset: true })])
}

export async function sampleDoc() {
  const pd = await PDFDocument.create()
  const [f, fb] = await serif(pd)
  const p = pd.addPage([595.28, 841.89]), ink = rgb(0.1, 0.09, 0.08), grey = rgb(0.45, 0.44, 0.42)
  const L = 70, R = 525
  let y = 760
  const t = (s: string, x: number, size: number, font = f, color = ink) => p.drawText(s, { x, y, size, font, color })
  const wrap = (s: string, x: number, w: number, sz: number, indent = 0) => {
    let line = '', first = true
    for (const wd of s.split(' ')) {
      const next = line ? `${line} ${wd}` : wd
      if (f.widthOfTextAtSize(next, sz) > w - (first ? indent : 0)) {
        t(line, x + (first ? indent : 0), sz)
        y -= sz * 1.5
        line = wd
        first = false
      } else line = next
    }
    if (line) {
      t(line, x + (first ? indent : 0), sz)
      y -= sz * 1.5
    }
  }
  const title = 'ҮЙЛЧИЛГЭЭНИЙ ГЭРЭЭ'
  t(title, (595.28 - fb.widthOfTextAtSize(title, 14)) / 2, 14, fb); y -= 30
  t('2026 оны 12 дугаар сарын 16', L, 11, f, grey)
  const no = '№ 2026/118', city = 'Улаанбаатар хот'
  t(no, (595.28 - f.widthOfTextAtSize(no, 11)) / 2, 11, f, grey)
  t(city, R - f.widthOfTextAtSize(city, 11), 11, f, grey); y -= 34
  wrap('Энэхүү гэрээг нэг талаас «Тал Ритейл» ХХК (цаашид «Захиалагч» гэх), нөгөө талаас «Орхон Системс» ХХК (цаашид «Гүйцэтгэгч» гэх) нар дараах нөхцөлөөр харилцан тохиролцож байгуулав.', L, R - L, 11.5, 24); y -= 10
  const clauses = [
    ['1. Гэрээний зүйл', 'Гүйцэтгэгч нь Захиалагчийн 1 дүгээр хавсралтад заасан салбаруудын кассын төхөөрөмжид сар бүр засвар үйлчилгээ хийнэ.'],
    ['2. Гэрээний хугацаа', 'Гэрээ 2027 оны 1 дүгээр сарын 1-нээс 12 дугаар сарын 31-ний хооронд хүчинтэй байна. Аль нэг тал 30 хоногийн өмнө бичгээр мэдэгдээгүй бол гэрээ нэг жилээр сунгагдана.'],
    ['3. Төлбөр', 'Захиалагч сар бүр 1,200,000 (нэг сая хоёр зуун мянга) төгрөгийг нэхэмжлэх хүлээн авснаас хойш ажлын 10 хоногт багтаан төлнө.'],
    ['4. Нууцлал', 'Талууд гэрээний хугацаанд болон гэрээ дуусгавар болсноос хойш хоёр жилийн турш нөгөө талын арилжааны нууцыг задруулахгүй.'],
    ['5. Маргаан шийдвэрлэх', 'Гэрээтэй холбоотой маргааныг талууд харилцан тохиролцох замаар шийдвэрлэнэ. Тохиролцоонд хүрээгүй тохиолдолд Монгол Улсын шүүхээр шийдвэрлүүлнэ.'],
  ]
  for (const [h, b] of clauses) {
    t(h, L, 11.5, fb); y -= 17
    wrap(b, L, R - L, 11.5, 24); y -= 9
  }
  const col = (x: number, who: string, co: string) => {
    let yy = 290
    const tt = (s: string, size: number, font = f, color = ink) => p.drawText(s, { x, y: yy, size, font, color })
    tt(who, 11.5, fb); yy -= 18
    tt(co, 11); yy -= 44
    for (const lab of ['Овог нэр', 'Гарын үсэг', 'Огноо']) {
      p.drawLine({ start: { x: x + 72, y: yy - 2 }, end: { x: x + 215, y: yy - 2 }, thickness: 0.5, color: grey })
      tt(lab, 10, f, grey); yy -= 44
    }
    tt('Т.Т.', 10, f, grey)
  }
  col(L, 'ЗАХИАЛАГЧ', '«Тал Ритейл» ХХК')
  col(318, 'ГҮЙЦЭТГЭГЧ', '«Орхон Системс» ХХК')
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
  new Promise<Blob>((r, rej) => c.toBlob((b) => (b ? r(b) : rej(new Error('зургийг хөрвүүлж чадсангүй'))), 'image/jpeg', 0.9)).then((b) =>
    b.arrayBuffer(),
  )

const PX_TO_PT = 0.75

// Word bullets use Symbol/Wingdings private-use glyphs that browsers can't draw.
const PUA_BULLETS: Record<string, string> = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖' }

// Lays the .docx out with docx-preview off-screen, then rasterizes each Word section into PDF pages.
// ponytail: pages are images (text not selectable); server-side LibreOffice conversion if fidelity matters.
export async function docxToPdf(file: File) {
  const [{ renderAsync }, { snapdom }] = await Promise.all([import('docx-preview'), import('@zumer/snapdom')])
  const host = document.createElement('div')
  // all:initial drops the app's inherited body type; .docx-host in styles.css undoes Tailwind preflight inside
  host.className = 'docx-host'
  host.style.cssText = 'all:initial;display:block;position:fixed;left:-100000px;top:0'
  document.body.append(host)
  try {
    await renderAsync(file, host, host, { inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false, useBase64URL: true })
    for (const st of host.querySelectorAll('style')) st.textContent = st.textContent!.replace(/[\uf0b7\uf0a7\uf0d8\uf0fc\uf076]/g, (c) => PUA_BULLETS[c])
    await document.fonts.ready
    const pd = await PDFDocument.create()
    for (const s of host.querySelectorAll<HTMLElement>('section.docx')) {
      const cs = getComputedStyle(s), w = s.offsetWidth, total = s.offsetHeight
      const pageH = parseFloat(cs.minHeight) || total, padT = parseFloat(cs.paddingTop), padB = parseFloat(cs.paddingBottom)
      const top0 = s.getBoundingClientRect().top
      const blocks = [...(s.querySelector(':scope > article')?.children ?? [])]
        .flatMap((el) => (el.tagName === 'TABLE' ? [...(el as HTMLTableElement).rows] : [el]))
        .map((el, i, all) => {
          const r = el.getBoundingClientRect(), prev = all[i - 1]
          // keep a heading with the block after it, as Word's built-in heading styles do
          const top = prev && /heading|title/i.test(prev.className) ? prev.getBoundingClientRect().top : r.top
          return { top: top - top0, bottom: r.bottom - top0 }
        })
      const full = await snapdom.toCanvas(s, { scale: 2, backgroundColor: '#fff', embedFonts: true })
      const k = full.width / w
      for (const [i, [a, b]] of paginate(blocks, total, pageH, padT, padB).entries()) {
        const dy = i ? padT : 0, h = Math.min(b - a, pageH - dy)
        const c = document.createElement('canvas')
        c.width = full.width
        c.height = Math.round(pageH * k)
        const g = c.getContext('2d')!
        g.fillStyle = '#fff'
        g.fillRect(0, 0, c.width, c.height)
        g.drawImage(full, 0, Math.round(a * k), full.width, Math.round(h * k), 0, Math.round(dy * k), full.width, Math.round(h * k))
        const img = await pd.embedJpg(await jpeg(c)), W = w * PX_TO_PT, H = pageH * PX_TO_PT
        pd.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H })
      }
    }
    if (!pd.getPageCount()) throw new Error('баримтад хуудас алга')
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
    // pdf-lib rotates counter-clockwise around (x, y), so offset that corner to keep the centre fixed
    const w = it.w * P.W, h = it.h * P.H, a = (-it.rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a)
    const cx = P.x0 + (it.x + it.w / 2) * P.W, cy = P.y0 + P.H - (it.y + it.h / 2) * P.H
    pages[it.pi].drawImage(img, {
      x: cx - (w / 2) * cos + (h / 2) * sin,
      y: cy - (w / 2) * sin - (h / 2) * cos,
      width: w,
      height: h,
      rotate: degrees(-it.rot),
    })
  }
  return pd.save()
}

export const safeName = (n: string) => n.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'баримт'

export function download(filename: string, data: Uint8Array) {
  const u = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = u
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(u), 5000)
}
