import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { MarkDialog } from '../components/MarkDialog'
import { KINDS, buildMarks, clamp, kind, loadStore, saveStore, type Kind, type Store } from '../lib/marks'
import { docxToPdf, download, imageToPdf, loadPdfjs, safeName, sampleDoc, signPdf, type Anchor, type PageInfo, type Placed } from '../lib/pdf'
import { DOCX_TYPE, signDocx, signImage } from '../lib/sign'

// Canvas, localStorage and pdf.js are browser-only; nothing here benefits from SSR.
export const Route = createFileRoute('/')({ ssr: false, component: Signet })

// The preview is always a PDF; `src` keeps the uploaded file so the download comes back in its own format.
type Source = { kind: 'pdf' } | { kind: 'docx'; file: File; anchors: Anchor[][] } | { kind: 'image'; file: File }
type Doc = { id: number; bytes: Uint8Array; name: string; ext: string; src: Source; sample: boolean; pdf: PDFDocumentProxy; pages: PageInfo[] }

const ADD_LABEL: Record<Kind, string> = { sig: 'Гарын үсэг зурах', stamp: 'Тамга нэмэх', name: 'Нэрээ бичих', date: 'Огноо бичих' }
const errText = (err: unknown) => (err as Error)?.message ?? String(err)

let uid = 0

function Signet() {
  const [store, setStore] = useState<Store>(loadStore)
  const [fontTick, setFontTick] = useState(0)
  const marks = useMemo(() => buildMarks(store), [store, fontTick])
  const [doc, setDoc] = useState<Doc | null>(null)
  const [status, setStatus] = useState<string | null>('PDF уншигчийг ачаалж байна…')
  const [placed, setPlaced] = useState<Placed[]>([])
  const [sel, setSel] = useState<number | null>(null)
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)
  const [dlgKind, setDlgKind] = useState<Kind | null>(null)
  const [saving, setSaving] = useState(false)
  const [over, setOver] = useState(false)
  const [ghost, setGhost] = useState<{ src: string; x: number; y: number } | null>(null)
  const tdrag = useRef<{ k: Kind; sx: number; sy: number; id: number; moved: boolean } | null>(null)
  const pagesRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const activePdf = useRef<PDFDocumentProxy | null>(null)

  const say = (text: string) => setMsg({ text })
  const fail = (text: string) => setMsg({ text, error: true })

  useEffect(() => {
    document.fonts?.load("400 110px 'PT Serif'", 'АаӨөҮү').then(() => setFontTick((t) => t + 1), () => {})
    sampleDoc()
      .then(async (b) => {
        if (request.current === 0) await openPdf(b, 'Үйлчилгээний гэрээ', 'pdf', { kind: 'pdf' }, 0, true)
      })
      .catch((err) => request.current === 0 && (setStatus(null), fail(`Жишээ баримтыг бэлтгэж чадсангүй: ${errText(err)}`)))
  }, [])

  async function openPdf(bytes: Uint8Array, name: string, ext: string, src: Source, token: number, sample = false) {
    if (token !== request.current) return
    setStatus('Нээж байна…')
    try {
      const pdfjs = await loadPdfjs()
      const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise
      const pages: PageInfo[] = []
      for (let i = 1; i <= pdf.numPages; i++) {
        const p = await pdf.getPage(i), v = p.getViewport({ scale: 1 })
        pages.push({ W: v.width, H: v.height, x0: p.view[0], y0: p.view[1], rot: (p.rotate || 0) % 360, transform: v.transform })
      }
      if (token !== request.current) {
        await pdf.loadingTask.destroy()
        return
      }
      const previous = activePdf.current
      activePdf.current = pdf
      setDoc({ id: ++uid, bytes, name, ext, src, sample, pdf, pages })
      if (previous) void previous.loadingTask.destroy().catch(() => {})
      setPlaced([])
      setSel(null)
      setMsg(null)
    } finally {
      if (token === request.current) setStatus(null)
    }
  }

  async function loadFile(f: File | undefined) {
    if (!f) return
    const token = ++request.current
    setStatus(null)
    setMsg(null)
    const n = f.name.toLowerCase()
    try {
      if (n.endsWith('.doc')) return fail('Хуучин .doc файлыг Word эсвэл LibreOffice-оор .docx эсвэл PDF болгож хадгалаад дахин нээнэ үү.')
      const name = f.name.replace(/\.[^.]+$/, ''), ext = n.match(/\.([^.]+)$/)?.[1] ?? ''
      if (f.type.startsWith('image/')) await openPdf(await imageToPdf(f), name, ['image/png', 'image/jpeg', 'image/webp'].includes(f.type) ? ext : 'png', { kind: 'image', file: f }, token)
      else if (n.endsWith('.docx')) {
        setStatus('Word файлыг уншиж байна…')
        const { pdf, anchors } = await docxToPdf(f)
        await openPdf(pdf, name, 'docx', { kind: 'docx', file: f, anchors }, token)
      } else if (f.type === 'application/pdf' || n.endsWith('.pdf')) await openPdf(new Uint8Array(await f.arrayBuffer()), name, 'pdf', { kind: 'pdf' }, token)
      else return fail('PDF, Word (.docx), JPG эсвэл PNG файл нээнэ үү.')
    } catch (err) {
      if (token === request.current) {
        setStatus(null)
        fail(`Файлыг нээж чадсангүй: ${errText(err)}`)
      }
    }
  }

  function place(k: Kind, pi: number, cx: number, cy: number) {
    const m = marks[k]
    if (!m) return setDlgKind(k)
    if (!doc) return fail('Эхлээд баримтаа нээнэ үү.')
    const pg = doc.pages[pi], r = m.w / m.h
    // default width in PDF points; text marks scale to ~13pt, close to body text
    let w = Math.min(0.9, (kind(k).pt || 13 * r) / pg.W), h = (w * pg.W) / r / pg.H
    if (h > 0.9) {
      h = 0.9
      w = (h * pg.H * r) / pg.W
    }
    const it: Placed = { id: ++uid, k, src: m.src, r, pi, x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h, rot: 0 }
    setPlaced((ps) => [...ps, it])
    setSel(it.id)
    if (!placed.length) say('Чирж зөөнө, буланг нь татаж томруулна, дээд бариулаар эргүүлнэ. Сум товчоор нарийн зөөж, R товчоор эргүүлж, Delete товчоор устгана.')
  }

  // Page with the most visible area, and the vertical centre of its visible slice.
  function visibleSpot() {
    let best = { i: 0, cy: 0.5 }, bv = -1
    for (const el of pagesRef.current!.querySelectorAll<HTMLElement>('[data-page]')) {
      const r = el.getBoundingClientRect(), top = Math.max(r.top, 0), bot = Math.min(r.bottom, innerHeight), v = bot - top
      if (v > bv) {
        bv = v
        best = { i: +el.dataset.page!, cy: clamp(((top + bot) / 2 - r.top) / r.height, 0.05, 0.95) }
      }
    }
    return best
  }

  function tapMark(k: Kind) {
    if (!marks[k]) return setDlgKind(k)
    if (!doc) return fail('Эхлээд баримтаа нээнэ үү.')
    const s = visibleSpot()
    place(k, s.i, 0.5, s.cy)
  }

  const update = (id: number, patch: Partial<Placed>) => setPlaced((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  const remove = (id: number) => (setPlaced((ps) => ps.filter((p) => p.id !== id)), setSel(null))

  function saveMark(patch: Partial<Store>) {
    const next = { ...store, ...patch }
    setStore(next)
    setDlgKind(null)
    if (!saveStore(next)) fail('Энэ хөтөч тэмдгийг хадгалж чадсангүй. Хуудсыг хаах хүртэл ашиглаж болно.')
    else say(doc ? 'Хадгаллаа. Одоо хуудас руу чирж тавина уу.' : 'Хадгаллаа.')
  }

  async function exportFile() {
    if (!doc) return fail('Эхлээд баримтаа нээнэ үү.')
    if (!placed.length) return fail('Хуудсан дээр дор хаяж нэг тэмдэг тавина уу.')
    setSaving(true)
    try {
      const fn = `${safeName(doc.name)} (гарын үсэгтэй).${doc.ext}`, src = doc.src
      if (src.kind === 'docx') download(fn, await signDocx(src.file, doc.pages, src.anchors, placed), DOCX_TYPE)
      else if (src.kind === 'image') download(fn, await signImage(src.file, placed))
      else download(fn, await signPdf(doc.bytes, doc.pages, placed))
      say(`«${fn}» татагдлаа.`)
    } catch (err) {
      fail(`Файл үүсгэж чадсангүй: ${errText(err)}`)
    } finally {
      setSaving(false)
    }
  }

  // Rail: drag a mark onto a page, or tap to drop it on the page in view.
  const rail = {
    onPointerDown(e: PointerEvent<HTMLDivElement>, k: Kind) {
      tdrag.current = { k, sx: e.clientX, sy: e.clientY, id: e.pointerId, moved: false }
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const t = tdrag.current
      if (!t || e.pointerId !== t.id) return
      if (!t.moved && Math.hypot(e.clientX - t.sx, e.clientY - t.sy) > 8) {
        const m = marks[t.k]
        if (!m || !doc) return
        t.moved = true
        e.currentTarget.setPointerCapture(e.pointerId)
        setGhost({ src: m.src, x: e.clientX, y: e.clientY })
      }
      if (t.moved) setGhost((g) => g && { ...g, x: e.clientX, y: e.clientY })
    },
    onPointerUp(e: PointerEvent<HTMLDivElement>) {
      const t = tdrag.current
      if (!t || e.pointerId !== t.id) return
      tdrag.current = null
      if (t.moved) {
        setGhost(null)
        const pg = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-page]')
        if (pg) {
          const r = pg.getBoundingClientRect()
          place(t.k, +pg.dataset.page!, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
        }
      } else if (Math.hypot(e.clientX - t.sx, e.clientY - t.sy) < 8) tapMark(t.k)
    },
    onPointerCancel() {
      tdrag.current = null
      setGhost(null)
    },
  }

  return (
    <div className="lg:grid lg:h-[calc(100dvh-52px)] lg:grid-cols-[272px_minmax(0,1fr)]">
      <aside className="border-b border-line bg-rail lg:flex lg:min-h-0 lg:flex-col lg:border-r lg:border-b-0">
        <p className="px-5 pt-5 pb-1 text-[13px] text-mut">
          Хуудас руу чирж тавина. Дарвал одоо харагдаж буй хуудсанд нэмэгдэнэ.
        </p>
        <ul className="flex overflow-x-auto lg:block lg:flex-1 lg:overflow-y-auto">
          {KINDS.map(({ k, label }) => {
            const m = marks[k]
            return (
              <li key={k} className="w-[200px] flex-none px-5 py-4 lg:w-auto lg:border-b lg:border-line lg:last:border-b-0">
                <div className="mb-2 flex items-baseline gap-2">
                  <span className="text-[13px] font-semibold">{label}</span>
                  {m?.sample && <span className="text-[12px] text-faint">жишээ</span>}
                  {m && (
                    <button type="button" className="btn-text ml-auto" onClick={() => setDlgKind(k)}>
                      {m.sample ? 'Солих' : 'Засах'}
                    </button>
                  )}
                </div>
                {m ? (
                  <div
                    tabIndex={0}
                    role="button"
                    aria-label={`${label}: хуудсанд тавих`}
                    className={`h-[76px] cursor-grab touch-pan-x rounded-[2px] bg-slip px-3 shadow-slip ${k === 'name' || k === 'date' ? 'py-6' : 'py-2.5'} transition-shadow duration-150 select-none hover:shadow-paper active:cursor-grabbing lg:touch-none`}
                    onPointerDown={(e) => rail.onPointerDown(e, k)}
                    onPointerMove={rail.onPointerMove}
                    onPointerUp={rail.onPointerUp}
                    onPointerCancel={rail.onPointerCancel}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        tapMark(k)
                      }
                    }}
                  >
                    <img src={m.src} alt="" draggable={false} className="pointer-events-none size-full object-contain" />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDlgKind(k)}
                    className="grid h-[76px] w-full cursor-pointer place-items-center rounded-[2px] border border-dashed border-faint text-[13px] text-mut transition-colors duration-150 hover:border-stamp hover:text-stamp"
                  >
                    {ADD_LABEL[k]}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        <p className="hidden border-t border-line px-5 py-4 text-[12px] leading-snug text-faint lg:block">
          Бүх зүйл зөвхөн энэ хөтөчид хадгалагдана. Файл хаашаа ч илгээгдэхгүй.
        </p>
      </aside>

      <main
        className={`min-h-[calc(100dvh-52px)] bg-desk lg:min-h-0 lg:overflow-y-auto ${over ? 'outline-2 -outline-offset-8 outline-stamp outline-dashed' : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            setOver(true)
          }
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
        onDrop={(e) => {
          setOver(false)
          if (e.dataTransfer.files.length) {
            e.preventDefault()
            loadFile(e.dataTransfer.files[0])
          }
        }}
      >
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-desk px-6 py-3">
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            Файл нээх
          </button>
          <input
            ref={fileRef}
            type="file"
            hidden
            accept=".pdf,.docx,.doc,application/pdf,image/*"
            onChange={(e) => (loadFile(e.target.files?.[0]), (e.target.value = ''))}
          />
          {doc && (
            <span className="min-w-0 truncate text-[13px] text-mut">
              <span className="text-ink">{doc.name}</span> · {doc.pages.length} хуудас
              {doc.sample && <span className="ml-2 text-faint">жишээ</span>}
            </span>
          )}
          <span className="flex-1" />
          {placed.length > 0 && (
            <button type="button" className="btn" onClick={() => (setPlaced([]), setSel(null), setMsg(null))}>
              Тэмдгийг арилгах
            </button>
          )}
          <button type="button" className="btn btn-primary" disabled={saving} onClick={exportFile}>
            {saving ? 'Бэлтгэж байна…' : `${doc?.ext.toUpperCase() || 'PDF'} татах`}
          </button>
          <p role="status" aria-live="polite" className={`basis-full text-[13px] empty:hidden ${msg?.error ? 'text-error' : 'text-mut'}`}>
            {msg?.text}
          </p>
        </div>

        <div
          ref={pagesRef}
          className="grid content-start justify-items-center gap-7 px-4 py-8 sm:px-8"
          onPointerDown={(e) => !(e.target as HTMLElement).closest('[data-mark]') && setSel(null)}
        >
          {status ? (
            <p className="py-16 text-[14px] text-mut">{status}</p>
          ) : (
            doc?.pages.map((info, i) => (
              <Page key={`${doc.id}-${i}`} pdf={doc.pdf} i={i} info={info} count={doc.pages.length}>
                {placed
                  .filter((it) => it.pi === i)
                  .map((it) => (
                    <PlacedMark
                      key={it.id}
                      it={it}
                      page={info}
                      selected={it.id === sel}
                      onSelect={() => setSel(it.id)}
                      onChange={(patch) => update(it.id, patch)}
                      onRemove={() => remove(it.id)}
                    />
                  ))}
              </Page>
            ))
          )}
        </div>
      </main>

      {ghost && (
        <img
          src={ghost.src}
          alt=""
          className="pointer-events-none fixed top-0 left-0 z-50 w-[150px] opacity-80"
          style={{ transform: `translate(${ghost.x}px,${ghost.y}px) translate(-50%,-50%)` }}
        />
      )}
      {dlgKind && <MarkDialog key={dlgKind} k={dlgKind} store={store} onSave={saveMark} onClose={() => setDlgKind(null)} />}
    </div>
  )
}

function Page({ pdf, i, info, count, children }: { pdf: PDFDocumentProxy; i: number; info: PageInfo; count: number; children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let task: { cancel(): void } | undefined, dead = false
    pdf.getPage(i + 1).then((p) => {
      const c = canvas.current
      if (dead || !c) return
      const dpr = Math.min(devicePixelRatio || 1, 2), vp = p.getViewport({ scale: (c.clientWidth * dpr) / info.W })
      c.width = Math.round(vp.width)
      c.height = Math.round(vp.height)
      const t = p.render({ canvas: c, viewport: vp })
      task = t
      t.promise.catch(() => {})
    })
    return () => {
      dead = true
      task?.cancel()
    }
  }, [pdf, i, info.W])

  return (
    <div className="w-full max-w-[820px]">
      <div data-page={i} className="relative bg-slip shadow-paper" style={{ aspectRatio: `${info.W} / ${info.H}` }}>
        <canvas ref={canvas} className="block size-full" />
        {children}
      </div>
      <p className="mt-2 text-right text-[12px] text-faint tabular-nums">
        {i + 1} / {count}
      </p>
    </div>
  )
}

type MarkProps = {
  it: Placed
  page: PageInfo
  selected: boolean
  onSelect: () => void
  onChange: (patch: Partial<Placed>) => void
  onRemove: () => void
}

function PlacedMark({ it, page, selected, onSelect, onChange, onRemove }: MarkProps) {
  const el = useRef<HTMLDivElement>(null)
  const drag = useRef<{ mode: 'mv' | 'rs' | 'rot'; sx: number; sy: number; ox: number; oy: number; ow: number; rect: DOMRect; c: { x: number; y: number } } | null>(null)

  useEffect(() => {
    if (selected) el.current?.focus({ preventScroll: true })
  }, [])

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    const t = e.target as HTMLElement
    if (t.dataset.act === 'del') return
    e.preventDefault()
    onSelect()
    const b = e.currentTarget.getBoundingClientRect()
    drag.current = {
      mode: t.dataset.act === 'rs' || t.dataset.act === 'rot' ? t.dataset.act : 'mv',
      sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, ow: it.w,
      rect: e.currentTarget.parentElement!.getBoundingClientRect(),
      c: { x: b.left + b.width / 2, y: b.top + b.height / 2 },
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus({ preventScroll: true })
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.sx) / d.rect.width, dy = (e.clientY - d.sy) / d.rect.height
    if (d.mode === 'mv') return onChange({ x: clamp(d.ox + dx, 0, 1 - it.w), y: clamp(d.oy + dy, 0, 1 - it.h) })
    if (d.mode === 'rot') {
      // handle sits above the mark, so pointing straight up is 0°; snaps to right angles within 4°
      let a = (Math.atan2(e.clientY - d.c.y, e.clientX - d.c.x) * 180) / Math.PI + 90
      a = ((a % 360) + 360) % 360
      const near = Math.round(a / 90) * 90
      return onChange({ rot: Math.abs(a - near) < 4 ? near % 360 : Math.round(a) })
    }
    // resize keeps aspect ratio, converting through page points since the page isn't square;
    // drag is projected onto the mark's own x axis so a rotated mark grows along its length
    const r = (it.rot * Math.PI) / 180
    const lx = ((e.clientX - d.sx) * Math.cos(r) + (e.clientY - d.sy) * Math.sin(r)) / d.rect.width
    let w = clamp(d.ow + lx, 0.03, 1 - it.x), h = (w * page.W) / it.r / page.H
    if (it.y + h > 1) {
      h = 1 - it.y
      w = (h * page.H * it.r) / page.W
    }
    onChange({ w, h })
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      return onRemove()
    }
    const st = e.shiftKey ? 0.02 : 0.004
    const mv = ({ ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] } as Record<string, number[]>)[e.key]
    if (mv) {
      e.preventDefault()
      onChange({ x: clamp(it.x + mv[0], 0, 1 - it.w), y: clamp(it.y + mv[1], 0, 1 - it.h) })
    }
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault()
      onChange({ rot: (it.rot + (e.shiftKey ? 345 : 15)) % 360 })
    }
  }

  return (
    <div
      ref={el}
      data-mark
      data-sel={selected || undefined}
      tabIndex={0}
      aria-label={kind(it.k).label}
      className="group absolute cursor-grab touch-none outline-offset-4 focus-visible:outline-1 data-[sel]:outline-1 data-[sel]:outline-stamp data-[sel]:outline-dashed"
      style={{ left: `${it.x * 100}%`, top: `${it.y * 100}%`, width: `${it.w * 100}%`, height: `${it.h * 100}%`, rotate: `${it.rot}deg` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={onKeyDown}
    >
      <img src={it.src} alt="" draggable={false} className="pointer-events-none block size-full" />
      <span
        data-act="rs"
        className="absolute -right-[9px] -bottom-[9px] hidden size-[10px] cursor-nwse-resize border border-slip bg-stamp group-data-[sel]:block before:absolute before:-inset-3"
      />
      <span
        data-act="rot"
        title="Эргүүлэх (R)"
        className="absolute -top-[26px] left-1/2 hidden size-[12px] -translate-x-1/2 cursor-grab rounded-full border border-slip bg-stamp group-data-[sel]:block before:absolute before:-inset-3 after:absolute after:top-full after:left-1/2 after:h-[14px] after:w-px after:bg-stamp"
      />
      <button
        type="button"
        data-act="del"
        aria-label="Устгах"
        onClick={onRemove}
        className="absolute -top-[30px] right-[-5px] hidden h-6 cursor-pointer rounded-[3px] border border-line bg-slip px-2 text-[12px] leading-none text-ink shadow-slip group-data-[sel]:block hover:border-error hover:text-error"
      >
        Устгах
      </button>
    </div>
  )
}
