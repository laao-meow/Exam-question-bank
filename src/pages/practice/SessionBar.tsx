import { useEffect, useRef } from 'react'
import { plural } from '../../lib/format'

/**
 * The sticky bar at the top of a question: name, marks or type, and Pause / End. The timer runs in the
 * background but is never shown (user's choice); the time taken appears on the marking card after "Show answer".
 */
export function SessionBar({ label, detail, marks, timed, exam, paused, showPause, onPause, onResume, onEnd }: {
  label: string
  /** Topics, shown once the answer is revealed ('' before then). */
  detail: string
  marks: number
  timed: boolean
  exam: boolean
  paused: boolean
  showPause: boolean
  onPause: () => void
  onResume: () => void
  onEnd: () => void
}) {
  // Tell the writing toolbar how tall this bar is, so it can stick just below it.
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const update = () => document.documentElement.style.setProperty('--session-bar-h', `${(parseFloat(getComputedStyle(el).top) || 0) + el.offsetHeight}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    window.addEventListener('resize', update)
    return () => { observer.disconnect(); window.removeEventListener('resize', update) }
  })

  return (
    <div className="card session-bar" ref={bar}>
      <div className="session-info">
        <strong>{label}</strong>
        <span className="muted small">
          {/* Topics stay hidden until the answer is shown, so they don't give away what the question is about. */}
          {detail ? `${detail} · ` : ''}
          {timed ? plural(marks, 'mark') : exam ? 'Exam' : 'Non official'}
        </span>
      </div>
      <span className={`untimed ${paused ? 'paused' : ''}`}>{paused ? 'Paused' : ''}</span>
      <div className="session-actions">
        {showPause && (
          paused
            ? <button className="primary" onClick={onResume}>▶ Resume</button>
            : <button onClick={onPause}>❚❚ Pause</button>
        )}
        <button className="ghost" onClick={onEnd}>End</button>
      </div>
    </div>
  )
}
