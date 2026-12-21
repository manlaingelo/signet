import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { BLUE, clamp, drawStroke, kind, loadImg, processPhoto, today, trim, type Kind, type Point, type Store, type Tab } from '../lib/marks'

const INKS = [
  { c: BLUE, label: 'Цэнхэр бэх' },
  { c: '#15171c', label: 'Хар бэх' },
]
const swatch = 'size-7 cursor-pointer rounded-full ring-1 ring-line ring-offset-2 ring-offset-chrome aria-pressed:ring-2 aria-pressed:ring-stamp'
const TAB_LABEL: Record<Tab, string> = { draw: 'Зурах', photo: 'Зургаас авах', text: 'Бичих' }
const field = 'mt-4 grid gap-1.5 text-[13px] font-medium'
const input = 'h-10 rounded-[4px] border border-line bg-slip px-3 text-[15px] font-normal hover:border-faint'
const small = 'text-[13px] text-mut'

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
  const [tint, setTint] = useState<string | null>(null)
  const [txt, setTxt] = useState(k === 'name' ? store.name : store.date || today())
  const dThr = useDeferredValue(thr)
  const preview = useMemo(() => photo && processPhoto(photo, dThr, mode, tint), [photo, dThr, mode, tint])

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
      setNote('Зургийг уншиж чадсангүй.')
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
    if (!res) return setNote(tab === 'draw' ? 'Эхлээд гарын үсгээ зурна уу.' : 'Эхлээд зураг сонгоно уу.')
    onSave({ [k]: res })
  }

  return (
    <dialog
      ref={dlg}
      onClose={onClose}
      aria-labelledby="dlg-title"
      className="m-auto w-[min(560px,calc(100vw-24px))] rounded-[6px] bg-chrome text-ink shadow-paper"
    >
      <div className="flex items-baseline gap-6 border-b border-line px-6 pt-5">
        <h2 id="dlg-title" className="pb-3 text-[17px] font-semibold">{K.label}</h2>
        {K.tabs.length > 1 && (
          <div role="tablist" className="flex gap-5">
            {K.tabs.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className="-mb-px cursor-pointer border-b-2 border-transparent pb-3 text-[14px] text-mut transition-colors duration-150 hover:text-ink aria-selected:border-stamp aria-selected:text-ink"
              >
                {TAB_LABEL[t]}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="px-6 pt-5 pb-5">
        {tab === 'draw' && (
          <div>
            <div className="relative rounded-[2px] bg-slip shadow-slip">
              <canvas
                ref={pad}
                aria-label="Гарын үсэг зурах талбар"
                className="block h-[200px] w-full cursor-crosshair touch-none"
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
              <div className="pointer-events-none absolute right-8 bottom-10 left-8 border-t border-line pt-1.5 text-[12px] text-faint">
                Энэ шугамын дээр гарын үсгээ зурна уу
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2" role="group" aria-label="Бэхний өнгө">
                {INKS.map((i) => (
                  <button
                    key={i.c}
                    type="button"
                    aria-label={i.label}
                    title={i.label}
                    aria-pressed={ink === i.c}
                    onClick={() => setInk(i.c)}
                    style={{ background: i.c }}
                    className={swatch}
                  />
                ))}
              </div>
              <span className="flex-1" />
              <button type="button" className="btn-text" onClick={() => (strokes.current.pop(), redraw())}>Буцаах</button>
              <button type="button" className="btn-text" onClick={() => ((strokes.current = []), redraw())}>Арилгах</button>
            </div>
            <p className={`${small} mt-3`}>Үзгээр ч, хуруугаар ч болно. Цаасан дээр зурдаг шигээ зураарай.</p>
          </div>
        )}

        {tab === 'photo' && (
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="btn">
                Зураг сонгох
                <input type="file" accept="image/*" hidden onChange={(e) => (pickPhoto(e.target.files?.[0]), (e.target.value = ''))} />
              </label>
              <span className={`${small} min-w-0 flex-1`}>
                {pname ||
                  (k === 'stamp'
                    ? 'Цагаан цаасан дээр тамгаа дараад, гэрэлтэй газар тэгш тавьж зургийг нь авна уу.'
                    : 'Цагаан цаасан дээр гарын үсгээ зураад, гэрэлтэй газар тэгш тавьж зургийг нь авна уу.')}
              </span>
            </div>
            <div className="mt-4 h-[150px] rounded-[2px] bg-slip bg-[repeating-conic-gradient(var(--color-rail)_0_25%,transparent_0_50%)] bg-[length:14px_14px] p-3 shadow-slip">
              <div className="flex size-full items-center justify-center overflow-hidden text-center">
                {!photo ? (
                  <span className={small}>Цаасыг нь арилгасан байдлаар энд харагдана.</span>
                ) : preview ? (
                  <img src={preview.src} alt="Цэвэрлэсэн зураг" className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className={small}>Юу ч үлдсэнгүй. Гулсуурыг баруун тийш шилжүүлнэ үү.</span>
                )}
              </div>
            </div>
            <div className="grid gap-x-4 sm:grid-cols-2">
              <label className={field}>
                Юуг үлдээх
                <select className={input} value={mode} onChange={(e) => setMode(e.target.value as 'ink' | 'stamp')}>
                  <option value="ink">Бэхийг (гарын үсэг)</option>
                  <option value="stamp">Өнгөт бэхийг (тамга)</option>
                </select>
              </label>
              <label className={field}>
                Цэвэрлэх хэмжээ
                <input type="range" min={70} max={225} value={thr} onChange={(e) => setThr(+e.target.value)} className="h-10 w-full accent-stamp" />
              </label>
            </div>
            <div className="mt-4 flex items-center gap-2" role="group" aria-label="Өнгө">
              <button
                type="button"
                aria-pressed={tint === null}
                onClick={() => setTint(null)}
                className="h-7 cursor-pointer rounded-full px-3 text-[13px] ring-1 ring-line ring-offset-2 ring-offset-chrome aria-pressed:ring-2 aria-pressed:ring-stamp"
              >
                Эх өнгө
              </button>
              {INKS.map((i) => (
                <button
                  key={i.c}
                  type="button"
                  aria-label={i.label}
                  title={i.label}
                  aria-pressed={tint === i.c}
                  onClick={() => setTint(i.c)}
                  style={{ background: i.c }}
                  className={swatch}
                />
              ))}
              <label
                title="Өөр өнгө"
                className={`${swatch} ${tint && !INKS.some((i) => i.c === tint) ? 'ring-2 ring-stamp' : ''} grid place-items-center overflow-hidden bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]`}
              >
                <input
                  type="color"
                  aria-label="Өөр өнгө"
                  value={tint ?? '#000000'}
                  onChange={(e) => setTint(e.target.value)}
                  className="size-0 opacity-0"
                />
              </label>
            </div>
          </div>
        )}

        {tab === 'text' && (
          <div>
            <label className="grid gap-1.5 text-[13px] font-medium">
              {k === 'name' ? 'Овог нэр' : 'Огноо'}
              <input
                type="text"
                autoComplete={k === 'name' ? 'name' : 'off'}
                autoFocus
                className={`${input} h-12 font-serif text-[18px]`}
                value={txt}
                onChange={(e) => setTxt(e.target.value)}
                placeholder={k === 'name' ? 'Жишээ нь: Б. Болд' : today()}
              />
            </label>
            <p className={`${small} mt-2`}>
              {k === 'name' ? 'Бичсэнээрээ хуудсан дээр гарна.' : 'Өнөөдрийн огноогоор үлдээвэл өдөр бүр өөрөө шинэчлэгдэнэ.'}
            </p>
          </div>
        )}

        <p role="alert" className="mt-3 min-h-5 text-[13px] text-error">{note}</p>
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => dlg.current?.close()}>Болих</button>
          <button type="button" className="btn btn-primary" onClick={save}>Хадгалах</button>
        </div>
      </div>
    </dialog>
  )
}
