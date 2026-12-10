import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type { Region, SourceDoc } from '../db'
import { loadSource, type LoadedSource } from '../lib/sourceRender'

export interface ShownRegion extends Region {
  /** Text shown in the box corner. */
  tag: string
  kind: 'question' | 'scheme' | 'saved'
  /** Present for regions that can be removed. */
  onRemove?: () => void
}

/** Shows every page of a source, lets the user drag boxes on pages, and draws existing boxes. */
export function SourceViewer({ source, regions, drawKind, drawEnabled, onDraw }: {
  source: SourceDoc
  regions: ShownRegion[]
  drawKind: 'question' | 'scheme'
  drawEnabled: boolean
  onDraw: (r: Region) => void
}) {
  const [loaded, setLoaded] = useState<LoadedSource>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    let alive = true
    setLoaded(undefined)
    setError(undefined)
    loadSource(source).then((l) => alive && setLoaded(l), (e) => alive && setError(String(e.message ?? e)))
    return () => {
      alive = false
    }
  }, [source])

  if (error) return <p className="error">Could not open “{source.name}”: {error}</p>
  if (!loaded) return <p className="muted pad">Opening “{source.name}”…</p>
  return (
    <div className="pages">
      {Array.from({ length: loaded.pageCount }, (_, i) => (
        <PageView
          key={i}
          page={i}
          source={source}
          loaded={loaded}
          regions={regions.filter((r) => r.page === i)}
          drawKind={drawKind}
          drawEnabled={drawEnabled}
          onDraw={onDraw}
        />
      ))}
    </div>
  )
}

function PageView({ page, source, loaded, regions, drawKind, drawEnabled, onDraw }: {
  page: number
  source: SourceDoc
  loaded: LoadedSource
  regions: ShownRegion[]
  drawKind: 'question' | 'scheme'
  drawEnabled: boolean
  onDraw: (r: Region) => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvasHost = useRef<HTMLDivElement>(null)
  const [aspect, setAspect] = useState(1.414)
  const [visible, setVisible] = useState(false)
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number }>()

  useEffect(() => {
    loaded.pageSize(page).then((s) => setAspect(s.height / s.width))
  }, [loaded, page])

  // Only render pages near the screen.
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!visible || !wrap.current || !canvasHost.current) return
    let alive = true
    const host = canvasHost.current
    const cssWidth = wrap.current.clientWidth
    loaded.pageSize(page).then(async (s) => {
      const scale = (cssWidth * Math.min(window.devicePixelRatio || 1, 2)) / s.width
      const canvas = await loaded.render(page, scale)
      if (!alive) return
      canvas.className = 'page-canvas'
      host.replaceChildren(canvas)
    })
    return () => {
      alive = false
    }
  }, [visible, loaded, page])

  const pos = (e: RPointerEvent) => {
    const r = wrap.current!.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    }
  }
  const down = (e: RPointerEvent) => {
    if (!drawEnabled || e.button !== 0) return
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const p = pos(e)
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
  }
  const move = (e: RPointerEvent) => {
    if (!drag) return
    const p = pos(e)
    setDrag({ ...drag, x1: p.x, y1: p.y })
  }
  const up = () => {
    if (!drag) return
    const r = norm(drag)
    setDrag(undefined)
    // Ignore accidental clicks.
    if (r.w > 0.02 && r.h > 0.01) onDraw({ sourceId: source.id, page, ...r })
  }

  return (
    <div className="page">
      <div className="page-bar">
        <span>Page {page + 1}</span>
        <button
          className="small"
          onClick={() => onDraw({ sourceId: source.id, page, x: 0, y: 0, w: 1, h: 1 })}
          title="Add the whole page as one box"
        >
          Use whole page
        </button>
      </div>
      <div
        ref={wrap}
        className={`page-surface ${drawEnabled ? 'drawing' : ''}`}
        style={{ aspectRatio: `1 / ${aspect}` }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDrag(undefined)}
      >
        <div ref={canvasHost} className="canvas-host" />
        {regions.map((r, i) => (
          <div key={i} className={`box box-${r.kind}`} style={boxStyle(r)}>
            <span className="box-tag">
              {r.tag}
              {r.onRemove && (
                <button className="box-x" onClick={r.onRemove} aria-label={`Remove ${r.tag}`}>✕</button>
              )}
            </span>
          </div>
        ))}
        {drag && <div className={`box box-${drawKind} box-live`} style={boxStyle(norm(drag))} />}
      </div>
    </div>
  )
}

const norm = (d: { x0: number; y0: number; x1: number; y1: number }) => ({
  x: Math.min(d.x0, d.x1),
  y: Math.min(d.y0, d.y1),
  w: Math.abs(d.x1 - d.x0),
  h: Math.abs(d.y1 - d.y0),
})

const boxStyle = (r: { x: number; y: number; w: number; h: number }) => ({
  left: `${r.x * 100}%`,
  top: `${r.y * 100}%`,
  width: `${r.w * 100}%`,
  height: `${r.h * 100}%`,
})
