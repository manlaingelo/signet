import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { BLUE, clamp, drawStroke, kind, loadImg, processPhoto, today, trim, type Kind, type Point, type Store, type Tab } from '../lib/marks'

const INKS = [
  { c: BLUE, label: 'Blue ink' },
  { c: '#15171c', label: 'Black ink' },
]
const TAB_LABEL: Record<Tab, string> = { draw: 'Draw', photo: 'From a photo', text: 'Text' }
const field = 'grid gap-1 text-sm mt-2.5'
const input = 'min-h-11 rounded-lg border border-line bg-bg px-2.5 text-base'

type Props = { k: Kind; store: Store; onSave: (patch: Partial<Store>) => void; onClose: () => void }

export function MarkDialog({ k, store, onSave, onClose }: Props) {
  const K = kind(k)
  const dlg = useRef<HTMLDialogElement>(null)
  const pad = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<Point[][]>([])
  const cur = useRef<Point[] | null>(null)
  const [tab, setTab] = useState<Tab>(K.tabs[0])
  const [ink, setInk] = useState(BLUE)
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null)
  const [pname, setPname] = useState('')
  const [mode, setMode] = useState<'ink' | 'stamp'>(k === 'stamp' ? 'stamp' : 'ink')
  const [thr, setThr] = useState(150)
  const [txt, setTxt] = useState(k === 'name' ? store.name : store.date || today())
  const dThr = useDeferredValue(thr)
  const preview = useMemo(() => photo && processPhoto(photo, dThr, mode, ink), [photo, dThr, mode, ink])

  useEffect(() => {
    dlg.current?.showModal()
  }, [])

  const redraw = () => {
    const c = pad.current
    if (!c) return
    const g = c.getContext('2d')!
    g.clearRect(0, 0, c.width, c.height)
    const sc = c.width / (c.getBoundingClientRect().width || 1)
    for (const s of strokes.current) drawStroke(g, s, sc, ink)
  }

  useEffect(() => {
    if (tab !== 'draw') return
    const size = () => {
      const c = pad.current!, r = c.getBoundingClientRect()
      if (!r.width) return
      const d = devicePixelRatio || 1
      c.width = Math.round(r.width * d)
      c.height = Math.round(r.height * d)
      redraw()
    }
    size()
    addEventListener('resize', size)
    return () => removeEventListener('resize', size)
  })

  const padImage = () => {
    if (!strokes.current.length) return null
    const r = pad.current!.getBoundingClientRect(), sc = 3
    const c = document.createElement('canvas')
    c.width = Math.round(r.width * sc)
    c.height = Math.round(r.height * sc)
    const g = c.getContext('2d')!
    for (const s of strokes.current) drawStroke(g, s, sc, ink)
    return trim(c, 12)
  }

  const pickPhoto = async (f: File | undefined) => {
    if (!f) return
    const u = URL.createObjectURL(f)
    try {
      setPhoto(await loadImg(u))
      setPname(f.name)
      setNote('')
    } catch {
      setNote('Could not read that image.')
    } finally {
      URL.revokeObjectURL(u)
    }
  }

  const save = () => {
    if (tab === 'text') {
      const v = txt.trim()
      return onSave(k === 'name' ? { name: v } : { date: v && v !== today() ? v : null })
    }
    const res = tab === 'draw' ? padImage() : preview
    if (!res) return setNote(tab === 'draw' ? 'Draw your signature first.' : 'Choose a photo first.')
    onSave({ [k]: res })
  }

  return (
    <dialog
      ref={dlg}
      onClose={onClose}
      className="m-auto w-[min(580px,calc(100vw-20px))] rounded-[14px] bg-bg text-ink shadow-[0_20px_60px_rgba(0,0,0,.35)]"
    >
      <div className="px-[18px] pt-[18px] pb-4">
        <h3 className="mb-2.5 text-2xl leading-[1.1]">{K.label}</h3>

        {K.tabs.length > 1 && (
          <div role="tablist" className="mb-3 flex gap-1 border-b border-line">
            {K.tabs.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className="-mb-px min-h-11 cursor-pointer border-b-[3px] border-transparent px-3.5 text-mut aria-selected:border-brand aria-selected:font-semibold aria-selected:text-ink"
              >
                {TAB_LABEL[t]}
              </button>
            ))}
          </div>
        )}

        {tab === 'draw' && (
          <div>
            <div className="relative rounded-[10px] border border-line bg-white">
              <canvas
                ref={pad}
                className="block h-[220px] w-full cursor-crosshair touch-none"
                onPointerDown={(e) => {
                  e.preventDefault()
                  e.currentTarget.setPointerCapture(e.pointerId)
                  const r = e.currentTarget.getBoundingClientRect()
                  cur.current = [{ x: e.clientX - r.left, y: e.clientY - r.top, w: 3.2, t: e.timeStamp }]
                  strokes.current.push(cur.current)
                  setNote('')
                  redraw()
                }}
                onPointerMove={(e) => {
                  const stroke = cur.current
                  if (!stroke) return
                  const r = e.currentTarget.getBoundingClientRect(), ne = e.nativeEvent
                  const evs = ne.getCoalescedEvents?.() ?? []
                  for (const ev of evs.length ? evs : [ne]) {
                    const x = ev.clientX - r.left, y = ev.clientY - r.top, l = stroke[stroke.length - 1]
                    const d = Math.hypot(x - l.x, y - l.y)
                    if (d < 1.2) continue
                    const dt = Math.max(1, ev.timeStamp - l.t)
                    // pen pressure when available, otherwise faster strokes draw thinner
                    const tw = ev.pointerType === 'pen' && ev.pressure > 0 ? 1.1 + ev.pressure * 4 : clamp(4.4 - (d / dt) * 1.1, 1.5, 4.4)
                    stroke.push({ x, y, w: l.w * 0.65 + tw * 0.35, t: ev.timeStamp })
                  }
                  redraw()
                }}
                onPointerUp={() => (cur.current = null)}
                onPointerCancel={() => (cur.current = null)}
              />
              <div className="pointer-events-none absolute right-6 bottom-11 left-6 border-t border-[#c9ccd4] pt-1 text-xs text-[#8a909c]">
                Sign above the line
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-sm">
              <span>Ink</span>
              {INKS.map((i) => (
                <button
                  key={i.c}
                  type="button"
                  aria-label={i.label}
                  aria-pressed={ink === i.c}
                  onClick={() => setInk(i.c)}
                  style={{ background: i.c }}
                  className="size-11 cursor-pointer rounded-full border-[3px] border-bg shadow-[0_0_0_1px_var(--color-line)] aria-pressed:shadow-[0_0_0_3px_var(--color-brand)]"
                />
              ))}
              <span className="flex-1" />
              <button type="button" className="btn" onClick={() => (strokes.current.pop(), redraw())}>Undo</button>
              <button type="button" className="btn" onClick={() => ((strokes.current = []), redraw())}>Clear</button>
            </div>
            <p className="mt-1.5 text-[13px] text-mut">A pen or finger both work. Sign the way you sign on paper.</p>
          </div>
        )}

        {tab === 'photo' && (
          <div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-sm">
              <label className="btn">
                Choose photo
                <input type="file" accept="image/*" hidden onChange={(e) => (pickPhoto(e.target.files?.[0]), (e.target.value = ''))} />
              </label>
              <span className="text-[13px] text-mut">
                {pname || `${k === 'stamp' ? 'Stamp' : 'Sign'} on white paper, photograph it flat in good light.`}
              </span>
            </div>
            <label className={field}>
              Keep
              <select className={input} value={mode} onChange={(e) => setMode(e.target.value as 'ink' | 'stamp')}>
                <option value="ink">Ink only, recoloured (signature)</option>
                <option value="stamp">Coloured ink only (stamp)</option>
              </select>
            </label>
            <label className={field}>
              Clean-up strength
              <input type="range" min={70} max={225} value={thr} onChange={(e) => setThr(+e.target.value)} className="min-h-8 w-full" />
            </label>
            <div className="mt-2.5 grid min-h-[120px] place-items-center rounded-[10px] border border-line bg-[#fff_repeating-conic-gradient(#f1f2f5_0_25%,#fff_0_50%)_0_0/16px_16px] p-2.5">
              {!photo ? (
                <span className="text-[13px] text-[#7a808c]">Preview appears here, with the paper removed</span>
              ) : preview ? (
                <img src={preview.src} alt="Cleaned preview" className="max-h-[200px] max-w-full" />
              ) : (
                <span className="text-[13px] text-[#7a808c]">Nothing left after clean-up. Move the slider right.</span>
              )}
            </div>
          </div>
        )}

        {tab === 'text' && (
          <div>
            <label className={field}>
              {k === 'name' ? 'Full name' : 'Date'}
              <input type="text" autoComplete="name" autoFocus className={input} value={txt} onChange={(e) => setTxt(e.target.value)} />
            </label>
            <p className="mt-1.5 text-[13px] text-mut">
              {k === 'name' ? 'Written as typed, for "Name" lines on forms.' : "Leave as today's date and it updates every day."}
            </p>
          </div>
        )}

        <div role="alert" className="mt-2 min-h-5 text-sm text-danger">{note}</div>
        <div className="mt-1.5 flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => dlg.current?.close()}>Cancel</button>
          <button type="button" className="btn btn-pri" onClick={save}>Save</button>
        </div>
      </div>
    </dialog>
  )
}
