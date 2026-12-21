import { PDFDocument, degrees, rgb, type PDFImage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import serifRegular from '../assets/fonts/pt-serif-regular.ttf?url'
import serifBold from '../assets/fonts/pt-serif-bold.ttf?url'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { loadImg, type Kind } from './marks'
import { footerBand, paginate } from './paginate'
import { imagePlacement } from './geometry'

export type PageInfo = { W: number; H: number; x0: number; y0: number; rot: number; transform: number[] }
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

// Word's single line = the font's Windows ascent + descent; fallbacks for common fonts that docs don't embed.
const WIN_RATIO: Record<string, number> = { arial: 1.15, 'times new roman': 1.15, calibri: 1.221, cambria: 1.172, georgia: 1.136 }

function fontLineRatio(b64: string) {
  const d = new DataView(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer)
  const at: Record<string, number> = {}
  for (let i = 0, n = d.getUint16(4); i < n; i++) {
    const o = 12 + i * 16
    at[String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3))] = d.getUint32(o + 8)
  }
  return (d.getInt16(at.hhea + 4) - d.getInt16(at.hhea + 6) + d.getInt16(at.hhea + 8)) / d.getUint16(at.head + 18)
}

function wordLineRatio(family: string, measured: number) {
  // Calibrated against the reference Word layout for this Mulish font metric.
  // Its OS/2 Windows ratio (1.362) produced excess pages in the reference.
  return family === 'mulish' && Math.abs(measured - 1.255) < 0.001 ? 1.275 : measured
}

// docx-preview turns Word's "auto" spacing into a multiple of the font size and leaves single spacing at
// the browser's "normal"; Word multiplies the font's Windows line height instead (Mulish: 1.36 vs 1.0/1.26),
// so pages overflow at different lines. Rescale every paragraph by its main font's ratio.
// ponytail: one ratio per paragraph (its first run's font); mixed-font lines are approximate.
export function matchWordLines(host: HTMLElement) {
  const ratio = new Map(Object.entries(WIN_RATIO))
  for (const st of host.querySelectorAll('style')) {
    for (const m of st.textContent!.matchAll(/@font-face\s*{[^}]*?font-family:\s*['"]?([^;'"]+)['"]?;[^}]*?base64,([A-Za-z0-9+/=]+)/g)) {
      const f = m[1].trim().toLowerCase()
      if (!ratio.has(f)) {
        try {
          ratio.set(f, wordLineRatio(f, fontLineRatio(m[2])))
        } catch {}
      }
    }
    st.textContent = st.textContent!.replace(/line-height:\s*([\d.]+)\s*(;|})/g, 'line-height: calc($1 * var(--wr, 1))$2')
  }
  const base = document.createElement('style')
  base.textContent = ':where(section.docx p) { line-height: var(--wr, normal) }'
  host.append(base)
  let last: CSSStyleDeclaration | null = null
  for (const p of host.querySelectorAll<HTMLElement>('section.docx p')) {
    const run = [...p.querySelectorAll('span')].find((s) => s.textContent!.trim())
    const cs: CSSStyleDeclaration | null = run ? getComputedStyle(run) : last
    if (!cs) continue
    last = cs
    // the paragraph's own font sizes its strut and empty lines, like Word's paragraph mark
    p.style.fontSize = cs.fontSize
    p.style.fontFamily = cs.fontFamily
    p.style.setProperty('--wr', String(ratio.get(cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim().toLowerCase()) ?? 1.15))
    if (/^[\d.]+$/.test(p.style.lineHeight)) p.style.lineHeight = `calc(${p.style.lineHeight} * var(--wr))`
  }
}

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
function counterText(n: number, style = 'decimal') {
  if (style === 'decimal-leading-zero') return String(n).padStart(2, '0')
  if (/alpha|latin/.test(style)) {
    let s = ''
    for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(97 + ((k - 1) % 26)) + s
    return style.startsWith('upper') ? s.toUpperCase() : s
  }
  if (/roman/.test(style)) {
    let s = '', k = n
    for (const [v, r] of ROMAN) for (; k >= v; k -= v) s += r
    return style.startsWith('upper') ? s.toUpperCase() : s
  }
  return String(n)
}

// snapdom re-computes CSS counters itself and gets counter-set wrong (2.1 came out as 2.2), so replay the
// counters here and give each numbered paragraph its number as a literal string before the snapshot.
// docx-preview resets each level to start - 1 and counts up where it appears, so a level not yet counted
// since its last reset shows start - 1; Word shows its start value ("%1.%2" with level 0 at 9 gives 9.1).
export function freezeListNumbers(host: HTMLElement) {
  const pairs = (v: string) => [...v.matchAll(/([\w-]+)\s+(-?\d+)/g)].map((m) => [m[1], +m[2]] as const)
  const val = new Map(pairs(getComputedStyle(document.documentElement).counterReset))
  const counted = new Set<string>()
  let css = '', i = 0
  for (const p of host.querySelectorAll<HTMLElement>('section.docx p')) {
    for (const [k, v] of pairs(getComputedStyle(p).counterSet)) val.set(k, v), counted.delete(k)
    const b = getComputedStyle(p, '::before')
    if (!b.content.includes('counter(')) continue
    for (const [k, v] of pairs(b.counterIncrement)) val.set(k, (val.get(k) ?? 0) + v), counted.add(k)
    p.dataset.n = String(++i)
    const text = b.content.replace(/counter\(\s*([\w-]+)\s*(?:,\s*([\w-]+)\s*)?\)/g, (_, k: string, st?: string) =>
      JSON.stringify(counterText((val.get(k) ?? 0) + (counted.has(k) ? 0 : 1), st)),
    )
    css += `p[data-n="${i}"]::before { content: ${text} !important; counter-increment: none !important }\n`
  }
  const st = document.createElement('style')
  st.textContent = css
  host.append(st)
}

// Splittable pieces of a paragraph, like Word's widow/orphan control: each line on its own,
// except that at least two lines stay together at the start and at the end.
export function lineUnits(el: Element, top0: number) {
  const rg = document.createRange()
  rg.selectNodeContents(el)
  const lines: { top: number; bottom: number }[] = []
  for (const r of [...rg.getClientRects()].filter((r) => r.height).sort((a, b) => a.top - b.top)) {
    const l = lines[lines.length - 1]
    if (l && r.top - top0 < l.bottom - 2) l.bottom = Math.max(l.bottom, r.bottom - top0)
    else lines.push({ top: r.top - top0, bottom: r.bottom - top0 })
  }
  if (lines.length < 4) return []
  for (let i = 1; i < lines.length; i++) lines[i].top = lines[i - 1].bottom
  const n = lines.length
  return [{ top: lines[0].top, bottom: lines[1].bottom }, ...lines.slice(2, n - 2), { top: lines[n - 2].top, bottom: lines[n - 1].bottom }]
}

// Lays the .docx out with docx-preview off-screen, then rasterizes each Word section into PDF pages.
// ponytail: pages are images (text not selectable); server-side LibreOffice conversion if fidelity matters.
// A body paragraph on a preview page: its text (to find it in the .docx) and its top as a fraction of page height.
export type Anchor = { text: string; nth: number; y: number }

// Returns the preview PDF and, per page, the paragraphs laid out on it, so signDocx can pin each mark to
// the paragraph next to it and the mark follows that text however Word paginates.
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
    matchWordLines(host)
    freezeListNumbers(host)
    const pd = await PDFDocument.create(), anchors: Anchor[][] = [], seen = new Map<string, number>()
    for (const s of host.querySelectorAll<HTMLElement>('section.docx')) {
      const cs = getComputedStyle(s), w = s.offsetWidth, total = s.offsetHeight, pageH = parseFloat(cs.minHeight) || total
      const top0 = s.getBoundingClientRect().top, arts = [...s.querySelectorAll(':scope > article')]
      const art = arts[0], lastArt = arts[arts.length - 1]
      // everything above the article (margin + header) and below it (footer + margin) repeats on every page
      const ar = art?.getBoundingClientRect(), end = lastArt?.getBoundingClientRect()
      const headH = ar ? ar.top - top0 : parseFloat(cs.paddingTop), bodyEnd = end ? end.bottom - top0 : total - parseFloat(cs.paddingBottom)
      // A section's min-height leaves unused space after short articles. Only the
      // actual footer/notes and bottom margin belong to the repeating band.
      const trailing: { bottom: number; marginBottom: number }[] = []
      for (let el = lastArt?.nextElementSibling; el && end; el = el.nextElementSibling) {
        trailing.push({ bottom: el.getBoundingClientRect().bottom - end.bottom, marginBottom: parseFloat(getComputedStyle(el).marginBottom) || 0 })
      }
      const footH = footerBand(parseFloat(cs.paddingBottom), trailing)
      const blocks = arts.flatMap((article) => [...article.children])
        .flatMap((el) => (el.tagName === 'TABLE' ? [...(el as HTMLTableElement).rows] : [el]))
        .flatMap((el, i, all) => {
          const r = el.getBoundingClientRect(), prev = all[i - 1]
          // keep a heading with the block after it, as Word's built-in heading styles do
          const top = (prev && /heading|title/i.test(prev.className) ? prev.getBoundingClientRect().top : r.top) - top0
          const units = el.tagName === 'TR' ? [] : lineUnits(el, top0)
          if (units.length < 2) return [{ top, bottom: r.bottom - top0 }]
          units[0].top = top
          units[units.length - 1].bottom = r.bottom - top0
          return units
        })
      const paras = arts.flatMap((article) => [...article.children]).flatMap((el) => {
        const text = el.tagName === 'P' ? el.textContent!.replace(/\s+/g, '') : ''
        if (!text) return []
        const nth = seen.get(text) ?? 0, r = el.getBoundingClientRect()
        seen.set(text, nth + 1)
        return [{ text, nth, top: r.top - top0 }]
      })
      const full = await snapdom.toCanvas(s, { scale: 2, backgroundColor: '#fff', embedFonts: true })
      const k = full.width / w, px = (v: number) => Math.round(v * k)
      const copy = (g: CanvasRenderingContext2D, from: number, h: number, to: number) =>
        h > 0 && g.drawImage(full, 0, px(from), full.width, px(h), 0, px(to), full.width, px(h))
      for (const [a, b] of paginate(blocks, bodyEnd, pageH, headH, footH)) {
        const from = Math.max(a, headH)
        anchors.push(paras.filter((p) => p.top >= from && p.top < b).map((p) => ({ text: p.text, nth: p.nth, y: (headH + p.top - from) / pageH })))
        const c = document.createElement('canvas')
        c.width = full.width
        c.height = px(pageH)
        const g = c.getContext('2d')!
        g.fillStyle = '#fff'
        g.fillRect(0, 0, c.width, c.height)
        copy(g, 0, headH, 0)
        copy(g, from, Math.min(b - from, pageH - headH - footH), headH)
        copy(g, bodyEnd, footH, pageH - footH)
        const img = await pd.embedJpg(await jpeg(c)), W = w * PX_TO_PT, H = pageH * PX_TO_PT
        pd.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H })
      }
    }
    if (!pd.getPageCount()) throw new Error('баримтад хуудас алга')
    return { pdf: await pd.save(), anchors }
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
    // Invert the preview viewport, including page rotation and crop offsets.
    const { x, y, width, height, angle } = imagePlacement(P.transform, P.W, P.H, it)
    pages[it.pi].drawImage(img, {
      x, y, width, height,
      rotate: degrees(angle),
    })
  }
  return pd.save()
}

export const safeName = (n: string) => n.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'баримт'

export function download(filename: string, data: Uint8Array | Blob, type = 'application/pdf') {
  const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data as BlobPart], { type }))
  const a = document.createElement('a')
  a.href = u
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(u), 5000)
}
