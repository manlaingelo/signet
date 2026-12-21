import JSZip from 'jszip'
import { loadImg } from './marks'
import type { Anchor, PageInfo, Placed } from './pdf'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const NS = [
  `xmlns:w="${W}"`,
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
].join(' ')
const EMU_PER_PT = 12700
export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml')
const str = (d: Document) => {
  const s = new XMLSerializer().serializeToString(d)
  return s.startsWith('<?xml') ? s : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + s
}

// A floating picture in front of text, placed from the page's left edge and from the top of its anchor
// paragraph (dy, in page fractions); Word rotates it around its centre.
function drawing(it: Placed, P: PageInfo, dy: number, rid: string, id: number) {
  const e = (v: number) => Math.round(v * EMU_PER_PT)
  const cx = e(it.w * P.W), cy = e(it.h * P.H)
  return `<w:r ${NS}><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251660000 + id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">
<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${e(it.x * P.W)}</wp:posOffset></wp:positionH>
<wp:positionV relativeFrom="paragraph"><wp:posOffset>${e(dy * P.H)}</wp:posOffset></wp:positionV>
<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="Signet ${id}"/><wp:cNvGraphicFramePr/>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="signet-${id}.png"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm rot="${Math.round(it.rot * 60000)}"><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>
</wp:anchor></w:drawing></w:r>`
}

// Adds each placed mark to the original .docx as a floating picture anchored to the nearest paragraph on its
// preview page, offset as in the preview, so it stays beside that text when Word re-paginates.
// Nothing else in the file changes.
// ponytail: only body paragraphs outside tables anchor marks; a mark over a table offsets from the paragraph
// above it, so a table that Word lays out taller than the preview shifts it.
export async function signDocx(file: Blob, info: PageInfo[], anchors: Anchor[][], placed: Placed[]) {
  const zip = await JSZip.loadAsync(file)
  const read = (p: string) => zip.file(p)?.async('string') ?? Promise.reject(new Error(`${p} алга`))
  const relsPath = 'word/_rels/document.xml.rels'
  const [doc, rels, types] = await Promise.all([
    read('word/document.xml'),
    zip.file(relsPath)?.async('string') ?? Promise.resolve('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'),
    read('[Content_Types].xml'),
  ]).then((a) => a.map(xml))

  const inTable = (el: Element) => {
    for (let e = el.parentElement; e; e = e.parentElement) if (e.localName === 'tbl') return true
    return false
  }
  const paras = [...doc.getElementsByTagNameNS(W, 'p')].filter((p) => !inTable(p))
  const texts = paras.map((p) => [...p.getElementsByTagNameNS(W, 't')].map((t) => t.textContent).join('').replace(/\s+/g, ''))
  const find = (a: Anchor) => {
    let n = a.nth
    return paras[texts.findIndex((t) => t === a.text && n-- === 0)]
  }
  // the paragraph starting closest above the mark (else the first one below it) that exists in the file
  const anchorFor = (it: Placed) => {
    const byDist = [...(anchors[it.pi] ?? [])].sort((p, q) => (p.y > it.y ? 1 : 0) - (q.y > it.y ? 1 : 0) || Math.abs(p.y - it.y) - Math.abs(q.y - it.y))
    for (const a of byDist) {
      const p = find(a)
      if (p) return { p, dy: it.y - a.y }
    }
    throw new Error(`${it.pi + 1}-р хуудсанд тэмдгийг байрлуулах мөр олдсонгүй`)
  }

  const media = new Map<string, string>()
  const relIds = new Set([...rels.documentElement.children].map((r) => r.getAttribute('Id')))
  const drawingIds = new Set([...doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing', 'docPr')].map((p) => Number(p.getAttribute('id'))))
  let id = 7000, serial = 0
  for (const it of placed) {
    let rid = media.get(it.src)
    if (!rid) {
      let target: string
      do {
        serial++
        rid = `rIdSignet${serial}`
        target = `media/signet-${serial}.png`
      } while (relIds.has(rid) || zip.file(`word/${target}`))
      relIds.add(rid)
      zip.file(`word/${target}`, it.src.split(',')[1], { base64: true })
      const rel = rels.createElementNS(rels.documentElement.namespaceURI, 'Relationship')
      rel.setAttribute('Id', rid)
      rel.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image')
      rel.setAttribute('Target', target)
      rels.documentElement.append(rel)
      media.set(it.src, rid)
    }
    const { p, dy } = anchorFor(it)
    do { id++ } while (drawingIds.has(id))
    drawingIds.add(id)
    const run = doc.importNode(xml(drawing(it, info[it.pi], dy, rid, id)).documentElement, true)
    const pPr = [...p.children].find((c) => c.localName === 'pPr')
    p.insertBefore(run, pPr ? pPr.nextSibling : p.firstChild)
  }

  if (![...types.documentElement.children].some((c) => c.getAttribute('Extension')?.toLowerCase() === 'png')) {
    const d = types.createElementNS(types.documentElement.namespaceURI, 'Default')
    d.setAttribute('Extension', 'png')
    d.setAttribute('ContentType', 'image/png')
    types.documentElement.prepend(d)
  }
  zip.file('word/document.xml', str(doc))
  zip.file(relsPath, str(rels))
  zip.file('[Content_Types].xml', str(types))
  return zip.generateAsync({ type: 'blob', mimeType: DOCX_TYPE })
}

// Draws the marks onto the original image at full resolution and keeps its format.
export async function signImage(file: File, placed: Placed[]) {
  const u = URL.createObjectURL(file)
  const im = await loadImg(u).finally(() => URL.revokeObjectURL(u))
  const c = document.createElement('canvas'), Wd = (c.width = im.naturalWidth), Ht = (c.height = im.naturalHeight)
  const g = c.getContext('2d')!
  g.drawImage(im, 0, 0)
  for (const it of placed) {
    const m = await loadImg(it.src), w = it.w * Wd, h = it.h * Ht
    g.save()
    g.translate((it.x + it.w / 2) * Wd, (it.y + it.h / 2) * Ht)
    g.rotate((it.rot * Math.PI) / 180)
    g.drawImage(m, -w / 2, -h / 2, w, h)
    g.restore()
  }
  const type = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ? file.type : 'image/png'
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('зургийг хадгалж чадсангүй'))), type, 0.92))
}
