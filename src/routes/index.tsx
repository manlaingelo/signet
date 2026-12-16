import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { MarkDialog } from '../components/MarkDialog'
import { KINDS, buildMarks, clamp, kind, loadStore, saveStore, type Kind, type Store } from '../lib/marks'
import { docxToPdf, download, imageToPdf, loadPdfjs, safeName, sampleDoc, signPdf, type PageInfo, type Placed } from '../lib/pdf'

// Canvas, localStorage and pdf.js are browser-only; nothing here benefits from SSR.
export const Route = createFileRoute('/')({ ssr: false, component: Signet })

type Doc = { id: number; bytes: Uint8Array; name: string; sample: boolean; pdf: PDFDocumentProxy; pages: PageInfo[] }

let uid = 0

function Signet() {
  const [store, setStore] = useState<Store>(loadStore)
  const [fontTick, setFontTick] = useState(0)
  const marks = useMemo(() => buildMarks(store), [store, fontTick])
  const [doc, setDoc] = useState<Doc | null>(null)
  const [status, setStatus] = useState<string | null>('Loading the PDF engine…')
  const [placed, setPlaced] = useState<Placed[]>([])
  const [sel, setSel] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  const [dlgKind, setDlgKind] = useState<Kind | null>(null)
  const [saving, setSaving] = useState(false)
  const [over, setOver] = useState(false)
  const [ghost, setGhost] = useState<{ src: string; x: number; y: number } | null>(null)
  const tdrag = useRef<{ k: Kind; sx: number; sy: number; id: number; moved: boolean } | null>(null)
  const pagesRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.fonts?.load('600 110px Literata', 'AaАаӨөҮү').then(() => setFontTick((t) => t + 1), () => {})
    sampleDoc()
      .then((b) => openPdf(b, 'Service agreement', true))
      .catch((err) => (setStatus(null), setMsg(`Could not prepare the sample: ${err?.message ?? err}`)))
  }, [])

  async function openPdf(bytes: Uint8Array, name: string, sample: boolean) {
    setStatus('Opening…')
    try {
      const pdfjs = await loadPdfjs()
      const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise
      const pages: PageInfo[] = []
      for (let i = 1; i <= pdf.numPages; i++) {
        const p = await pdf.getPage(i), v = p.getViewport({ scale: 1 })
        pages.push({ W: v.width, H: v.height, x0: p.view[0], y0: p.view[1], rot: (p.rotate || 0) % 360 })
      }
      // ponytail: previous PDFDocumentProxy is not destroyed; add pdf.destroy() if users open many large files
      setDoc({ id: ++uid, bytes, name, sample, pdf, pages })
      setPlaced([])
      setSel(null)
      setMsg(pages.some((p) => p.rot) ? 'This file has rotated pages. Marks are placed correctly on upright pages only.' : '')
    } finally {
      setStatus(null)
    }
  }

  async function loadFile(f: File | undefined) {
    if (!f) return
    setMsg('')
    const n = f.name.toLowerCase()
    try {
      if (n.endsWith('.doc')) return setMsg('Old .doc files need converting first: in Word or LibreOffice save as .docx or PDF, then open it here.')
      let bytes: Uint8Array
      if (f.type.startsWith('image/')) bytes = await imageToPdf(f)
      else if (n.endsWith('.docx')) {
        setStatus('Converting Word document…')
        bytes = await docxToPdf(f)
      }
      else if (f.type === 'application/pdf' || n.endsWith('.pdf')) bytes = new Uint8Array(await f.arrayBuffer())
      else return setMsg('Open a PDF, Word (.docx), JPG or PNG.')
      await openPdf(bytes, f.name.replace(/\.[^.]+$/, ''), false)
    } catch (err) {
      setStatus(null)
      setMsg(`Could not open that file: ${(err as Error)?.message ?? err}`)
    }
  }

  function place(k: Kind, pi: number, cx: number, cy: number) {
    const m = marks[k]
    if (!m) return setDlgKind(k)
    if (!doc) return setMsg('Open a document first.')
    const pg = doc.pages[pi], r = m.w / m.h
    // default width in PDF points; text marks scale to a ~17pt line height
    let w = Math.min(0.9, (kind(k).pt || 17 * r) / pg.W), h = (w * pg.W) / r / pg.H
    if (h > 0.9) {
      h = 0.9
      w = (h * pg.H * r) / pg.W
    }
    const it: Placed = { id: ++uid, k, src: m.src, r, pi, x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h }
    setPlaced((ps) => [...ps, it])
    setSel(it.id)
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
    if (!doc) return setMsg('Open a document first.')
    const s = visibleSpot()
    place(k, s.i, 0.5, s.cy)
  }

  const update = (id: number, patch: Partial<Placed>) => setPlaced((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  const remove = (id: number) => (setPlaced((ps) => ps.filter((p) => p.id !== id)), setSel(null))

  function saveMark(patch: Partial<Store>) {
    const next = { ...store, ...patch }
    setStore(next)
    setDlgKind(null)
    setMsg(!saveStore(next) ? 'This browser would not keep your marks. They will last until you close the page.' : doc ? 'Saved. Drag it onto the page.' : 'Saved.')
  }

  async function exportPdf() {
    if (!doc) return setMsg('Open a document first.')
    if (!placed.length) return setMsg('Place at least one mark on a page first.')
    setSaving(true)
    try {
      const fn = `${safeName(doc.name)}-signed.pdf`
      download(fn, await signPdf(doc.bytes, doc.pages, placed))
      setMsg(`Saved ${fn}`)
    } catch (err) {
      setMsg(`Could not create the PDF: ${(err as Error)?.message ?? err}`)
    } finally {
      setSaving(false)
    }
  }

  // Tray: drag a mark onto a page, or tap to drop it on the page in view.
  const tray = {
    onPointerDown(e: PointerEvent<HTMLDivElement>, k: Kind) {
      if ((e.target as HTMLElement).closest('button')) return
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
    <main className="mx-auto grid max-w-[1240px] grid-cols-[minmax(0,1fr)] gap-4 p-4 min-[900px]:grid-cols-[270px_minmax(0,1fr)]">
      <aside className="min-[900px]:sticky min-[900px]:top-4 min-[900px]:self-start">
        <h2 className="mb-0.5 text-xl">Your marks</h2>
        <p className="mb-2.5 text-sm text-mut">Drag onto a page, or tap one to drop it on the page in view.</p>
        <div className="flex gap-2.5 overflow-x-auto px-0.5 pt-0.5 pb-1.5 min-[900px]:flex-col min-[900px]:overflow-visible">
          {KINDS.map(({ k, label }) => {
            const m = marks[k]
            return (
              <div
                key={k}
                tabIndex={0}
                className="w-[156px] flex-none cursor-grab touch-pan-x rounded-[10px] border border-line bg-panel p-2 select-none min-[900px]:w-auto min-[900px]:touch-none"
                onPointerDown={(e) => tray.onPointerDown(e, k)}
                onPointerMove={tray.onPointerMove}
                onPointerUp={tray.onPointerUp}
                onPointerCancel={tray.onPointerCancel}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    tapMark(k)
                  }
                }}
              >
                <div className="grid h-[68px] place-items-center overflow-hidden rounded-md bg-white p-1.5">
                  {m ? (
                    <img src={m.src} alt={label} draggable={false} className="pointer-events-none max-h-14 max-w-full" />
                  ) : (
                    <span className="text-[13px] text-[#7a808c]">Not set yet</span>
                  )}
                </div>
                <div className="mt-1 flex items-center justify-between gap-1.5 text-sm">
                  <span>
                    {label}
                    {m?.sample && <em className="ml-1 text-xs text-danger not-italic">sample</em>}
                  </span>
                  <button
                    type="button"
                    className="min-h-11 cursor-pointer px-1.5 text-brand underline underline-offset-[3px]"
                    onClick={() => setDlgKind(k)}
                  >
                    {m && !m.sample ? 'Edit' : 'Create'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        <p className="mt-2 text-[13px] text-mut">Stored only in this browser, never uploaded.</p>
      </aside>

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="btn">
            Open PDF, Word or photo
            <input
              type="file"
              hidden
              accept=".pdf,.docx,.doc,application/pdf,image/*"
              onChange={(e) => (loadFile(e.target.files?.[0]), (e.target.value = ''))}
            />
          </label>
          {doc && (
            <span className="text-sm text-mut">
              {doc.name} · {doc.pages.length} {doc.pages.length > 1 ? 'pages' : 'page'}{' '}
              {doc.sample && <em className="text-danger not-italic">sample document</em>}
            </span>
          )}
          <span className="flex-1" />
          <button type="button" className="btn" onClick={() => (setPlaced([]), setSel(null), setMsg(''))}>
            Clear marks
          </button>
          <button type="button" className="btn btn-pri" disabled={saving} onClick={exportPdf}>
            {saving ? 'Preparing…' : 'Download signed PDF'}
          </button>
        </div>
        <div role="status" aria-live="polite" className="mb-2 min-h-[22px] text-sm text-brand">
          {msg}
        </div>
        <div
          ref={pagesRef}
          className={`grid min-h-[70vh] content-start justify-items-center gap-[18px] rounded-xl bg-desk p-4 ${over ? 'outline-[3px] -outline-offset-[6px] outline-brand outline-dashed' : ''}`}
          onPointerDown={(e) => !(e.target as HTMLElement).closest('[data-mark]') && setSel(null)}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              setOver(true)
            }
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            setOver(false)
            if (e.dataTransfer.files.length) {
              e.preventDefault()
              loadFile(e.dataTransfer.files[0])
            }
          }}
        >
          {status ? (
            <p className="py-10 text-[15px] text-mut">{status}</p>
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
      </section>

      {ghost && (
        <img
          src={ghost.src}
          alt=""
          className="pointer-events-none fixed top-0 left-0 z-50 w-[150px] opacity-85"
          style={{ transform: `translate(${ghost.x}px,${ghost.y}px) translate(-50%,-50%)` }}
        />
      )}
      {dlgKind && <MarkDialog key={dlgKind} k={dlgKind} store={store} onSave={saveMark} onClose={() => setDlgKind(null)} />}
    </main>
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
    <div
      data-page={i}
      className="relative w-full max-w-[860px] bg-white shadow-[0_1px_2px_rgba(0,0,0,.18),0_6px_20px_rgba(0,0,0,.08)]"
      style={{ aspectRatio: `${info.W} / ${info.H}` }}
    >
      <canvas ref={canvas} className="block size-full" />
      <span className="pointer-events-none absolute right-2 bottom-1.5 text-xs text-[#8a909c]">
        {i + 1} / {count}
      </span>
      {children}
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
  const drag = useRef<{ mode: 'mv' | 'rs'; sx: number; sy: number; ox: number; oy: number; ow: number; rect: DOMRect } | null>(null)

  useEffect(() => {
    if (selected) el.current?.focus({ preventScroll: true })
  }, [])

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    const t = e.target as HTMLElement
    if (t.dataset.act === 'del') return
    e.preventDefault()
    onSelect()
    drag.current = {
      mode: t.dataset.act === 'rs' ? 'rs' : 'mv',
      sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, ow: it.w,
      rect: e.currentTarget.parentElement!.getBoundingClientRect(),
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus({ preventScroll: true })
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.sx) / d.rect.width, dy = (e.clientY - d.sy) / d.rect.height
    if (d.mode === 'mv') return onChange({ x: clamp(d.ox + dx, 0, 1 - it.w), y: clamp(d.oy + dy, 0, 1 - it.h) })
    // resize keeps aspect ratio, converting through page points since the page isn't square
    let w = clamp(d.ow + dx, 0.03, 1 - it.x), h = (w * page.W) / it.r / page.H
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
  }

  const handle = 'absolute hidden rounded-full border-[3px] border-white shadow-[0_1px_4px_rgba(0,0,0,.3)] before:absolute group-data-[sel]:block'

  return (
    <div
      ref={el}
      data-mark
      data-sel={selected || undefined}
      tabIndex={0}
      aria-label={`${kind(it.k).label} mark`}
      className="group absolute cursor-grab touch-none data-[sel]:outline-2 data-[sel]:outline-offset-2 data-[sel]:outline-[#0b4f8a] data-[sel]:outline-dashed"
      style={{ left: `${it.x * 100}%`, top: `${it.y * 100}%`, width: `${it.w * 100}%`, height: `${it.h * 100}%` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={onKeyDown}
    >
      <img src={it.src} alt="" draggable={false} className="pointer-events-none block size-full" />
      <span data-act="rs" className={`${handle} -right-[13px] -bottom-[13px] size-[26px] cursor-nwse-resize bg-[#0b4f8a] before:-inset-2.5`} />
      <button
        type="button"
        data-act="del"
        aria-label="Remove"
        onClick={onRemove}
        className={`${handle} -top-[15px] -right-[15px] size-[30px] cursor-pointer bg-[#c1121f] p-0 text-base leading-none text-white before:-inset-2`}
      >
        ×
      </button>
    </div>
  )
}
