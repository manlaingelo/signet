export type Kind = 'sig' | 'stamp' | 'name' | 'date'
export type Tab = 'draw' | 'photo' | 'text'
export type Mark = { src: string; w: number; h: number; sample?: boolean }
export type Store = { sig: Mark | null; stamp: Mark | null; name: string; date: string | null }
export type Point = { x: number; y: number; w: number; t: number }

export const KINDS: { k: Kind; label: string; tabs: Tab[]; pt?: number }[] = [
  { k: 'sig', label: 'Гарын үсэг', tabs: ['draw', 'photo'], pt: 150 },
  { k: 'stamp', label: 'Тамга', tabs: ['photo'], pt: 105 },
  { k: 'name', label: 'Овог нэр', tabs: ['text'] },
  { k: 'date', label: 'Огноо', tabs: ['text'] },
]
export const kind = (k: Kind) => KINDS.find((x) => x.k === k)!

export const BLUE = '#0b4f8a'
const KEY = 'signet.v1'

export const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b)

export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
}

export const loadImg = (src: string) =>
  new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image()
    i.onload = () => res(i)
    i.onerror = rej
    i.src = src
  })

export function loadStore(): Store {
  const store: Store = { sig: null, stamp: null, name: '', date: null }
  try {
    return Object.assign(store, JSON.parse(localStorage.getItem(KEY) || 'null'))
  } catch {
    return store
  }
}

export function saveStore(s: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
    return true
  } catch {
    return false
  }
}

const ctx = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!

// Crops a canvas to its non-transparent bounding box (plus padding) and downsizes to `max` px.
export function trim(c: HTMLCanvasElement, pad = 8, max = 1400): Mark | null {
  const W = c.width, H = c.height, d = ctx(c).getImageData(0, 0, W, H).data
  let x0 = W, y0 = H, x1 = -1, y1 = -1
  for (let y = 0; y < H; y++) {
    const row = y * W * 4
    for (let x = 0; x < W; x++) {
      if (d[row + x * 4 + 3] > 10) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad)
  x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad)
  const w = x1 - x0 + 1, h = y1 - y0 + 1, s = Math.min(1, max / Math.max(w, h))
  const o = document.createElement('canvas')
  o.width = Math.round(w * s)
  o.height = Math.round(h * s)
  o.getContext('2d')!.drawImage(c, x0, y0, w, h, 0, 0, o.width, o.height)
  return { src: o.toDataURL('image/png'), w: o.width, h: o.height }
}

function sampleSig(): Mark {
  const c = document.createElement('canvas')
  c.width = 900
  c.height = 300
  const g = c.getContext('2d')!
  Object.assign(g, { strokeStyle: BLUE, lineCap: 'round', lineJoin: 'round', lineWidth: 7 })
  g.beginPath()
  g.moveTo(60, 200)
  const curves = [
    [90, 60, 150, 40, 140, 150], [130, 230, 200, 230, 230, 150], [250, 100, 272, 120, 265, 170],
    [262, 210, 300, 200, 320, 160], [340, 120, 360, 130, 370, 170], [380, 210, 420, 190, 440, 150],
    [470, 90, 520, 90, 540, 150], [560, 200, 600, 190, 640, 140], [680, 90, 760, 100, 840, 118],
  ] satisfies [number, number, number, number, number, number][]
  for (const b of curves) g.bezierCurveTo(...b)
  g.stroke()
  g.lineWidth = 5
  g.beginPath()
  g.moveTo(120, 242)
  g.bezierCurveTo(300, 214, 560, 214, 800, 234)
  g.stroke()
  return { ...trim(c)!, sample: true }
}

function textImg(s: string): Mark | null {
  if (!s) return null
  const c = document.createElement('canvas'), f = "400 110px 'PT Serif', Georgia, serif"
  let g = c.getContext('2d')!
  g.font = f
  c.width = Math.ceil(g.measureText(s).width) + 24
  c.height = 150
  g = ctx(c)
  g.font = f
  g.fillStyle = '#10131a'
  g.fillText(s, 12, 112)
  return trim(c, 6)
}

export const buildMarks = (s: Store): Record<Kind, Mark | null> => ({
  sig: s.sig || sampleSig(),
  stamp: s.stamp,
  name: textImg(s.name),
  date: textImg(s.date || today()),
})

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))

// Removes the paper from a photo. 'ink' keeps dark pixels recoloured to `ink`; 'stamp' keeps saturated pixels.
export function processPhoto(photo: HTMLImageElement, thr: number, mode: 'ink' | 'stamp', ink: string) {
  const s = Math.min(1, 1600 / Math.max(photo.naturalWidth, photo.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(photo.naturalWidth * s)
  c.height = Math.round(photo.naturalHeight * s)
  const g = ctx(c)
  g.drawImage(photo, 0, 0, c.width, c.height)
  const id = g.getImageData(0, 0, c.width, c.height), d = id.data, [ir, ig, ib] = hex(ink)
  const k = (255 - thr) * 0.45 + 16
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2], L = 0.299 * r + 0.587 * gg + 0.114 * b
    if (mode === 'ink') {
      if (L > thr) d[i + 3] = 0
      else {
        d[i] = ir; d[i + 1] = ig; d[i + 2] = ib
        d[i + 3] = Math.round(Math.min(1, (thr - L) / (thr * 0.5)) * 255)
      }
    } else {
      const sat = Math.max(r, gg, b) - Math.min(r, gg, b)
      d[i + 3] = sat < k ? 0 : Math.round(Math.min(1, (sat - k) / 50 + 0.35) * 255)
    }
  }
  g.putImageData(id, 0, 0)
  return trim(c, 6)
}

// Smooth variable-width stroke through midpoints of the sampled points.
export function drawStroke(g: CanvasRenderingContext2D, p: Point[], sc: number, ink: string) {
  Object.assign(g, { strokeStyle: ink, fillStyle: ink, lineCap: 'round', lineJoin: 'round' })
  if (p.length === 1) {
    g.beginPath()
    g.arc(p[0].x * sc, p[0].y * sc, (p[0].w * sc) / 2, 0, 7)
    g.fill()
    return
  }
  const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], m0 = i > 1 ? mid(p[i - 2], a) : a, m1 = mid(a, b)
    g.lineWidth = b.w * sc
    g.beginPath()
    g.moveTo(m0.x * sc, m0.y * sc)
    g.quadraticCurveTo(a.x * sc, a.y * sc, m1.x * sc, m1.y * sc)
    g.stroke()
  }
  const l = p[p.length - 1], m = mid(p[p.length - 2], l)
  g.lineWidth = l.w * sc
  g.beginPath()
  g.moveTo(m.x * sc, m.y * sc)
  g.lineTo(l.x * sc, l.y * sc)
  g.stroke()
}
