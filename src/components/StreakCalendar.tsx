import { useEffect, useMemo, useRef, useState } from 'react'
import type { Attempt } from '../db'
import { HEAT_STEPS, MISSED_COLOR, addDays, dailyAverage, dailyTotals, dayKey, heatColor, startOfDay, streaks } from '../lib/stats'

const DOW = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function StreakCalendar({ attempts, weeks = 53 }: { attempts: Attempt[]; weeks?: number }) {
  const days = useMemo(() => dailyTotals(attempts), [attempts])
  const avg = useMemo(() => dailyAverage(days), [days])
  const st = useMemo(() => streaks(days), [days])
  const [hover, setHover] = useState<string>()
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Show the most recent weeks first on narrow screens.
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [weeks])

  const today = startOfDay(Date.now())
  const todayKey = dayKey(today)
  const firstKey = [...days.keys()].sort()[0]
  // Grid ends with the week (Mon–Sun) containing today.
  const mondayIdx = (today.getDay() + 6) % 7
  const start = addDays(today, -mondayIdx - (weeks - 1) * 7)
  const cols = Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)))

  const describe = (k: string) => {
    const t = days.get(k)
    const date = new Date(k + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    if (!t) return `${date}: nothing done`
    const pct = avg ? Math.round((t.marks / avg) * 100) : 100
    return `${date}: ${t.marks} marks attempted (${pct}% of your average), ${t.questions} question${t.questions === 1 ? '' : 's'}, ${t.scored}/${t.marks} scored`
  }

  return (
    <div className="card stack tight streak">
      <div className="streak-head">
        <div className="streak-num">
          <strong>{st.current}</strong>
          <span>day streak{st.current > 0 && !st.doneToday ? ' · do a question today to keep it' : ''}</span>
        </div>
        <div className="streak-side">
          <span><strong>{st.longest}</strong> longest</span>
          <span><strong>{avg.toFixed(1)}</strong> marks/day average</span>
        </div>
      </div>
      <div className="cal-scroll" ref={scroller}>
        <div className="cal" style={{ gridTemplateColumns: `28px repeat(${weeks}, 13px)` }}>
          <div />
          {cols.map((c, i) => {
            const first = c.find((d) => d.getDate() === 1)
            return <div key={i} className="cal-month">{first || i === 0 ? MONTHS[(first ?? c[0]).getMonth()] : ''}</div>
          })}
          {DOW.map((label, row) => (
            <Row key={row} label={label}>
              {cols.map((c) => {
                const d = c[row]
                const k = dayKey(d)
                if (d > today) return <div key={k} className="cal-cell future" />
                if (!firstKey || k < firstKey) return <div key={k} className="cal-cell before" title="Before you started" />
                const t = days.get(k)
                return (
                  <div
                    key={k}
                    className={`cal-cell ${k === todayKey ? 'today' : ''}`}
                    style={{ background: heatColor(t?.marks ?? 0, avg) }}
                    title={describe(k)}
                    onMouseEnter={() => setHover(k)}
                    onMouseLeave={() => setHover(undefined)}
                    onClick={() => setHover(k)}
                  />
                )
              })}
            </Row>
          ))}
        </div>
      </div>
      <p className="muted small cal-readout" aria-live="polite">
        {hover ? describe(hover) : 'Tap or hover a day for details.'}
      </p>
      <div className="cal-legend" aria-label="Colour key: marks attempted compared with your daily average">
        <span className="muted small">Missed</span>
        <span className="cal-cell" style={{ background: MISSED_COLOR }} title="Missed day" />
        {HEAT_STEPS.map((s) => <span key={s.label} className="cal-cell" style={{ background: s.color }} title={`${s.label} of your daily average`} />)}
        <span className="muted small">Exceptional</span>
      </div>
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <div className="cal-dow">{label}</div>
      {children}
    </>
  )
}
