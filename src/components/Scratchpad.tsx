import { useEffect, useRef, useState } from 'react'
import { db } from '../db'
import { ImageStack } from './StoredImage'

/**
 * Pencil writing over a question plus blank working space below it.
 * Apple Pencil (and a mouse) writes; a finger scrolls unless "Draw with finger" is on.
 * Points are stored as fractions of the area's width, so writing stays in place if the
 * screen size changes. The writing survives reloads (kept in localStorage per question).
 */

type Tool = 'black' | 'blue' | 'red' | 'highlight' | 'erase'
interface Stroke {
  tool: Exclude<Tool, 'erase'>
  /** [x, y, pressure] with x and y as fractions of the area width. */
  pts: [number, number, number][]
}
interface Saved {
  questionId: string
  strokes: Stroke[]
  pages: number
}

const KEY = 'qb.scratch'
const PAGE = 0.75 // blank space added per "page", as a fraction of the width
const COLORS: Record<Stroke['tool'], string> = { black: '#111827', blue: '#1d4ed8', red: '#dc2626', highlight: '#facc15' }
const MAX_CANVAS_PIXELS = 15_000_000 // iPad Safari refuses canvases much bigger than ~16.7M pixels

function load(questionId: string): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    if (s && s.questionId === questionId) return s
  } catch { /* ignore */ }
  return { questionId, strokes: [], pages: 1 }
}

/** Forget the writing (e.g. when moving on to the next question). */
export const clearScratch = () => localStorage.removeItem(KEY)

export interface ScratchHandle {
  /** A picture of the question with the writing on it (null if nothing was written). */
  exportImage(): Promise<Blob | null>
  hasWriting(): boolean
}

export function Scratchpad({ questionId, imageIds, writing, onWritingChange, handle }: {
  questionId: string
  imageIds: string[]
  writing: boolean
  onWritingChange: (on: boolean) => void
  handle: { current: ScratchHandle | null }
}) {
  const [saved, setSaved] = useState<Saved>(() => load(questionId))
  const [tool, setTool] = useState<Tool>('black')
  const [finger, setFingerState] = useState(() => localStorage.getItem('qb.drawWithFinger') === '1')
  const setFinger = (v: boolean) => {
    localStorage.setItem('qb.drawWithFinger', v ? '1' : '0')
    setFingerState(v)
  }
  const [undoStack, setUndo] = useState<Stroke[][]>([])
  const [redoStack, setRedo] = useState<Stroke[][]>([])
  const area = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useRef<Stroke | null>(null)
  const strokesRef = useRef(saved.strokes)
  strokesRef.current = saved.strokes
  const frame = useRef(0)

  // A different question: start fresh.
  useEffect(() => {
    if (saved.questionId !== questionId) {
      setSaved(load(questionId))
      setUndo([])
      setRedo([])
    }
  }, [questionId, saved.questionId])

  const persist = (next: Saved) => {
    strokesRef.current = next.strokes
    setSaved(next)
    if (next.strokes.length || next.pages > 1) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  }
  const commit = (strokes: Stroke[]) => {
    const before = strokesRef.current
    setUndo((u) => [...u.slice(-99), before])
    setRedo([])
    persist({ ...saved, strokes })
  }

  /* ---------- drawing ---------- */

  const draw = () => {
    const c = canvas.current
    const a = area.current
    if (!c || !a) return
    const w = a.clientWidth
    const h = a.clientHeight
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, w * h)))
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
      c.style.width = `${w}px`
      c.style.height = `${h}px`
    }
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const all = live.current ? [...strokesRef.current, live.current] : strokesRef.current
    for (const s of all) paintStroke(ctx, s, w)
  }
  const redraw = () => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(draw)
  }

  useEffect(redraw, [saved])
  useEffect(() => {
    const a = area.current
    if (!a) return
    const ro = new ResizeObserver(redraw)
    ro.observe(a)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // iPad: stop the Pencil from scrolling the page (fingers still scroll).
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const stop = (e: TouchEvent) => {
      if (!writing) return
      const t = e.touches[0] as Touch & { touchType?: string }
      if (finger || t?.touchType === 'stylus') e.preventDefault()
    }
    c.addEventListener('touchstart', stop, { passive: false })
    c.addEventListener('touchmove', stop, { passive: false })
    return () => {
      c.removeEventListener('touchstart', stop)
      c.removeEventListener('touchmove', stop)
    }
  }, [writing, finger])

  const canDraw = (e: React.PointerEvent) => writing && (e.pointerType !== 'touch' || finger)
  const point = (e: { clientX: number; clientY: number; pressure: number; pointerType: string }): [number, number, number] => {
    const r = area.current!.getBoundingClientRect()
    const p = e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.width, p]
  }
  const eraseAt = (p: [number, number, number]) => {
    const radius = 0.015
    const kept = strokesRef.current.filter((s) => !s.pts.some(([x, y]) => Math.hypot(x - p[0], y - p[1]) < radius))
    if (kept.length !== strokesRef.current.length) {
      strokesRef.current = kept
      setSaved((cur) => ({ ...cur, strokes: kept }))
    }
  }
  const eraseStart = useRef<Stroke[] | null>(null)

  const onDown = (e: React.PointerEvent) => {
    if (!canDraw(e)) return
    e.preventDefault()
    try { canvas.current!.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
    if (tool === 'erase') {
      eraseStart.current = strokesRef.current
      eraseAt(point(e))
      return
    }
    live.current = { tool, pts: [point(e)] }
    redraw()
  }
  const onMove = (e: React.PointerEvent) => {
    if (!live.current && !eraseStart.current) return
    e.preventDefault()
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const p = point(ev)
      if (eraseStart.current) eraseAt(p)
      else live.current!.pts.push(p)
    }
    redraw()
  }
  const onUp = () => {
    if (eraseStart.current) {
      const before = eraseStart.current
      eraseStart.current = null
      if (before.length !== strokesRef.current.length) {
        setUndo((u) => [...u.slice(-99), before])
        setRedo([])
        persist({ ...saved, strokes: strokesRef.current })
      }
      return
    }
    const s = live.current
    live.current = null
    if (s) commit([...strokesRef.current, s])
  }

  const undo = () => {
    const prev = undoStack[undoStack.length - 1]
    if (!prev) return
    setUndo(undoStack.slice(0, -1))
    setRedo([...redoStack, saved.strokes])
    persist({ ...saved, strokes: prev })
  }
  const redo = () => {
    const next = redoStack[redoStack.length - 1]
    if (!next) return
    setRedo(redoStack.slice(0, -1))
    setUndo([...undoStack, saved.strokes])
    persist({ ...saved, strokes: next })
  }
  const clear = () => {
    if (!saved.strokes.length || !confirm('Clear all your writing on this question?')) return
    commit([])
  }

  /* ---------- export (for saving mistakes) ---------- */

  handle.current = {
    hasWriting: () => strokesRef.current.length > 0,
    async exportImage() {
      const a = area.current
      const strokes = strokesRef.current
      if (!a || !strokes.length) return null
      const W = 1200
      const aw = a.clientWidth
      // Where each question image sits, as fractions of the width (matches the screen exactly).
      const imgs = [...a.querySelectorAll<HTMLImageElement>('.image-stack img')].map((el, i) => ({
        id: imageIds[i],
        top: el.offsetTop / aw,
        left: el.offsetLeft / aw,
        width: el.offsetWidth / aw,
        height: el.offsetHeight / aw,
      }))
      const imagesBottom = imgs.reduce((m, r) => Math.max(m, r.top + r.height), 0)
      const lowest = strokes.reduce((m, s) => s.pts.reduce((mm, p) => Math.max(mm, p[1]), m), 0)
      const height = Math.min(a.clientHeight / aw, Math.max(imagesBottom, lowest + 0.04)) + 0.01
      const c = document.createElement('canvas')
      c.width = W
      c.height = Math.min(Math.round(height * W), 12_000)
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, c.width, c.height)
      for (const r of imgs) {
        const stored = r.id ? await db.blobs.get(r.id) : undefined
        if (!stored) continue
        const bmp = await createImageBitmap(stored.blob)
        ctx.drawImage(bmp, r.left * W, r.top * W, r.width * W, r.height * W)
        bmp.close?.()
      }
      for (const s of strokes) paintStroke(ctx, s, W)
      return new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.85))
    },
  }

  const showSpace = writing || saved.strokes.length > 0 || saved.pages > 1
  const TOOLS: { id: Tool; label: string; title: string }[] = [
    { id: 'black', label: '●', title: 'Black pen' },
    { id: 'blue', label: '●', title: 'Blue pen' },
    { id: 'red', label: '●', title: 'Red pen' },
    { id: 'highlight', label: '▬', title: 'Highlighter' },
    { id: 'erase', label: '⌫', title: 'Eraser (rubs out whole strokes)' },
  ]

  return (
    <div className="scratch">
      {writing ? (
        <div className="scratch-tools" role="toolbar" aria-label="Writing tools">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" title={t.title} aria-label={t.title} aria-pressed={tool === t.id}
              className={`tool tool-${t.id} ${tool === t.id ? 'on' : ''}`} onClick={() => setTool(t.id)}>{t.label}</button>
          ))}
          <span className="tool-sep" />
          <button type="button" className="tool" title="Undo" aria-label="Undo" disabled={!undoStack.length} onClick={undo}>↶</button>
          <button type="button" className="tool" title="Redo" aria-label="Redo" disabled={!redoStack.length} onClick={redo}>↷</button>
          <button type="button" className="tool text" onClick={clear} disabled={!saved.strokes.length}>Clear</button>
          <label className="tool-finger">
            <input type="checkbox" checked={finger} onChange={(e) => setFinger(e.target.checked)} /> Draw with finger
          </label>
          <span className="spacer" />
          <button type="button" className="primary" onClick={() => onWritingChange(false)}>Done</button>
        </div>
      ) : (
        <div className="row-buttons scratch-off">
          <button type="button" onClick={() => onWritingChange(true)}>✏️ Write</button>
          {saved.strokes.length > 0 && <span className="muted small">Your writing is kept until you move on.</span>}
        </div>
      )}
      <div ref={area} className={`scratch-area ${writing ? 'writing' : ''} ${writing && finger ? 'finger' : ''}`}>
        <ImageStack ids={imageIds} label="Question" />
        {showSpace && (
          <div className="scratch-space" style={{ paddingBottom: `${saved.pages * PAGE * 100}%` }} aria-label="Working space" />
        )}
        <canvas
          ref={canvas}
          className="scratch-canvas"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      </div>
      {writing && (
        <button type="button" className="block" onClick={() => persist({ ...saved, pages: saved.pages + 1 })}>+ More space</button>
      )}
    </div>
  )
}

function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, w: number) {
  const pts = s.pts
  if (!pts.length) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = COLORS[s.tool]
  ctx.fillStyle = COLORS[s.tool]
  if (s.tool === 'highlight') {
    // One path at constant width so overlapping parts of a stroke don't get darker.
    ctx.globalAlpha = 0.35
    ctx.globalCompositeOperation = 'multiply'
    ctx.lineWidth = 0.022 * w
    ctx.beginPath()
    ctx.moveTo(pts[0][0] * w, pts[0][1] * w)
    for (const p of pts.slice(1)) ctx.lineTo(p[0] * w, p[1] * w)
    if (pts.length === 1) ctx.lineTo(pts[0][0] * w + 0.1, pts[0][1] * w)
    ctx.stroke()
  } else {
    const base = 0.0028 * w
    if (pts.length === 1) {
      ctx.beginPath()
      ctx.arc(pts[0][0] * w, pts[0][1] * w, base * (0.5 + pts[0][2]) / 2, 0, Math.PI * 2)
      ctx.fill()
    }
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      ctx.lineWidth = base * (0.5 + (a[2] + b[2]) / 2)
      ctx.beginPath()
      ctx.moveTo(a[0] * w, a[1] * w)
      ctx.lineTo(b[0] * w, b[1] * w)
      ctx.stroke()
    }
  }
  ctx.restore()
}
