import { bySpecOrder } from '../lib/specPresets'
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { byName } from '../components/CategoryPicker'
import { Modal } from '../components/Modal'
import { Legend, Pie, SERIES, TRACK, foldSlices, type Slice } from '../components/Pie'
import { db, live, type Subcategory, type Subject } from '../db'
import { aggregate, countAttempts, formatDuration, periodStart, type Agg, type Period } from '../lib/stats'

type View = 'table' | 'pie'
type PieMode = 'scored' | 'practice' | 'lost'

const PERIODS: { id: Period; label: string }[] = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'all', label: 'All time' },
]
const PIE_MODES: { id: PieMode; label: string; hint: string }[] = [
  { id: 'scored', label: 'Scored vs lost', hint: 'Share of attempted marks you scored.' },
  { id: 'practice', label: 'Practice share', hint: 'Where your attempted marks went, by subcategory.' },
  { id: 'lost', label: 'Lost-marks share', hint: 'Where your lost marks came from, by subcategory.' },
]
const TARGET_PER_MARK = 45

const pct = (a: Agg) => (a.attempted ? Math.round((a.scored / a.attempted) * 100) : 0)
const perMark = (a: Agg) => (a.examAttempted ? a.examSeconds / a.examAttempted : 0)

export function Stats() {
  const [period, setPeriod] = useState<Period>('7d')
  const [view, setView] = useState<View>('table')
  const [mode, setMode] = useState<PieMode>('scored')
  const [openSubject, setOpenSubject] = useState<string>()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  // Off by default: non official questions only add their time. Remembered between visits.
  const [includeNon, setIncludeNonState] = useState(() => localStorage.getItem('qb.statsIncludeNonOfficial') === '1')
  const setIncludeNon = (v: boolean) => {
    localStorage.setItem('qb.statsIncludeNonOfficial', v ? '1' : '0')
    setIncludeNonState(v)
  }

  const data = useLiveQuery(async () => {
    const from = periodStart(period)
    const attempts = countAttempts(live(await db.attempts.where('at').aboveOrEqual(from).toArray()), await db.questions.toArray())
    const subjects = live(await db.subjects.toArray()).sort(byName)
    const subcats = live(await db.subcategories.toArray()).sort(bySpecOrder)
    return { ...aggregate(attempts, includeNon), subjects, subcats }
  }, [period, includeNon])

  if (!data) return null
  const { total, bySubject, bySub, subjects, subcats } = data
  // Rows/pies only for what's counted (non official questions may have added time alone).
  const counted = (a?: Agg) => !!a && a.questions > 0
  const active = subjects.filter((s) => counted(bySubject.get(s.id)))
  const subsOf = (s: Subject) => subcats.filter((c) => c.subjectId === s.id && counted(bySub.get(c.id)))

  const toggle = (id: string) => setExpanded((e) => {
    const n = new Set(e)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })

  return (
    <div className="stack">
      <div className="row-buttons">
        <h1>Stats</h1>
        <span className="spacer" />
        <Segmented options={PERIODS} value={period} onChange={setPeriod} label="Time period" />
      </div>

      <label className="switch-row">
        <input type="checkbox" role="switch" checked={includeNon} onChange={(e) => setIncludeNon(e.target.checked)} />
        <span className="switch" aria-hidden="true" />
        <span>Include non official questions</span>
      </label>
      <p className="muted small">
        {includeNon
          ? 'Non official questions count as 1 mark each: correct = 1/1, incorrect = 0/1.'
          : 'Marks and charts show Exam questions only. Time spent still includes non official questions.'}
      </p>

      <div className="tiles">
        <Tile value={formatDuration(total.seconds)} label="time spent" />
        <Tile value={String(total.questions)} label={`question${total.questions === 1 ? '' : 's'} done`} />
        <Tile value={`${total.scored}/${total.attempted}`} label={`marks scored (${pct(total)}%)`} />
        <Tile value={total.examAttempted ? `${Math.round(perMark(total))}s` : '—'} label={`average per mark (target ${TARGET_PER_MARK}s)`} />
      </div>

      {!active.length ? (
        <div className="card empty"><p>No questions answered in this period yet.</p></div>
      ) : (
        <>
          <div className="row-buttons">
            <Segmented options={[{ id: 'table', label: 'Table' }, { id: 'pie', label: 'Pie charts' }]} value={view} onChange={setView} label="View" />
            {view === 'pie' && <Segmented options={PIE_MODES} value={mode} onChange={setMode} label="Pie shows" />}
          </div>

          {view === 'table' ? (
            <div className="card table-card">
              <table className="stats-table">
                <thead>
                  <tr>
                    <th>Subject / subcategory</th>
                    <th className="num">Marks</th>
                    <th className="meter-col">%</th>
                    <th className="num">Per mark</th>
                    <th className="num">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {active.map((s) => {
                    const a = bySubject.get(s.id)!
                    const open = expanded.has(s.id)
                    return [
                      <tr key={s.id} className="subject-row" onClick={() => toggle(s.id)} aria-expanded={open}>
                        <td>
                          <span className="caret">{open ? '▾' : '▸'}</span>
                          <span className="dot" style={{ '--c': s.color } as React.CSSProperties} />
                          {s.name}
                        </td>
                        <StatCells a={a} />
                      </tr>,
                      ...(open ? subsOf(s).map((c) => (
                        <tr key={c.id} className="sub-row">
                          <td>{c.name}</td>
                          <StatCells a={bySub.get(c.id)!} />
                        </tr>
                      )) : []),
                    ]
                  })}
                </tbody>
              </table>
              <p className="muted small table-note">
                Tap a subject to see its subcategories. A question tagged with several subcategories counts fully in each of them.
                Per mark is time taken ÷ marks attempted on Exam questions; the target is {TARGET_PER_MARK}s.
              </p>
            </div>
          ) : (
            <>
              <p className="muted small">{PIE_MODES.find((m) => m.id === mode)!.hint} Tap a subject for its subcategories.</p>
              <div className="pie-grid">
                {active.map((s) => {
                  const a = bySubject.get(s.id)!
                  const slices = subjectSlices(mode, a, subsOf(s), subcats, bySub)
                  return (
                    <button key={s.id} className="card pie-card" onClick={() => setOpenSubject(s.id)}>
                      <h2>{s.name}</h2>
                      <Pie
                        slices={slices}
                        label={`${s.name}: ${PIE_MODES.find((m) => m.id === mode)!.label}`}
                        center={mode === 'scored' ? `${pct(a)}%` : String(mode === 'practice' ? a.attempted : a.attempted - a.scored)}
                        sub={mode === 'scored' ? `${a.scored}/${a.attempted}` : mode === 'practice' ? 'marks attempted' : 'marks lost'}
                      />
                      {mode !== 'scored' && <Legend slices={slices} />}
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </>
      )}

      {openSubject && (() => {
        const s = subjects.find((x) => x.id === openSubject)
        if (!s) return null
        return (
          <Modal title={`${s.name}: ${PIE_MODES.find((m) => m.id === mode)!.label}`} onClose={() => setOpenSubject(undefined)} wide>
            <Segmented options={PIE_MODES} value={mode} onChange={setMode} label="Pie shows" />
            <p className="muted small">{PERIODS.find((p) => p.id === period)!.label}. {PIE_MODES.find((m) => m.id === mode)!.hint}</p>
            <Breakdown mode={mode} subject={s} subs={subsOf(s)} allSubs={subcats} bySub={bySub} agg={bySubject.get(s.id)!} />
          </Modal>
        )
      })()}
    </div>
  )
}

/** A subcategory's colour: its fixed slot within the subject (alphabetical order), never its rank. */
function subColor(sub: Subcategory, allSubs: Subcategory[]) {
  const siblings = allSubs.filter((c) => c.subjectId === sub.subjectId)
  const i = siblings.findIndex((c) => c.id === sub.id)
  return i >= 0 && i < SERIES.length ? SERIES[i] : '#9ca3af'
}

function scoredSlices(a: Agg): Slice[] {
  return [
    { key: 'scored', label: 'Scored', value: a.scored, color: SERIES[0], detail: `${a.scored} marks` },
    { key: 'lost', label: 'Lost', value: a.attempted - a.scored, color: TRACK, detail: `${a.attempted - a.scored} marks` },
  ]
}

function subjectSlices(mode: PieMode, a: Agg, subs: Subcategory[], allSubs: Subcategory[], bySub: Map<string, Agg>): Slice[] {
  if (mode === 'scored') return scoredSlices(a)
  return foldSlices(subs.map((c) => {
    const x = bySub.get(c.id)!
    const v = mode === 'practice' ? x.attemptedShare : x.lostShare
    return { key: c.id, label: c.name, value: v, color: subColor(c, allSubs), detail: `${round1(v)} marks` }
  }))
}

function Breakdown({ mode, subject, subs, allSubs, bySub, agg }: {
  mode: PieMode
  subject: Subject
  subs: Subcategory[]
  allSubs: Subcategory[]
  bySub: Map<string, Agg>
  agg: Agg
}) {
  if (!subs.length) return <p className="muted">No subcategory data in this period.</p>
  if (mode === 'scored') {
    return (
      <div className="pie-grid small-pies">
        {subs.map((c) => {
          const a = bySub.get(c.id)!
          return (
            <div key={c.id} className="pie-cell">
              <Pie slices={scoredSlices(a)} size={130} label={`${c.name}: ${pct(a)}% scored`} center={`${pct(a)}%`} sub={`${a.scored}/${a.attempted}`} />
              <strong>{c.name}</strong>
              <span className="muted small">{a.examAttempted ? `${Math.round(perMark(a))}s per mark · ` : ''}{formatDuration(a.seconds)}</span>
            </div>
          )
        })}
      </div>
    )
  }
  const slices = subjectSlices(mode, agg, subs, allSubs, bySub)
  const lost = agg.attempted - agg.scored
  return (
    <div className="breakdown">
      <Pie
        slices={slices}
        size={220}
        label={`${subject.name} by subcategory`}
        center={String(mode === 'practice' ? agg.attempted : lost)}
        sub={mode === 'practice' ? 'marks attempted' : 'marks lost'}
      />
      <Legend slices={slices} />
      {mode === 'lost' && lost === 0 && <p className="muted">No marks lost in this period. 🎉</p>}
      <p className="muted small">Questions with several subcategories have their marks split evenly between them here, so the slices add up to the subject total.</p>
    </div>
  )
}

function StatCells({ a }: { a: Agg }) {
  const p = pct(a)
  const pm = perMark(a)
  return (
    <>
      <td className="num">{a.scored}/{a.attempted}</td>
      <td className="meter-col">
        <span className="meter" title={`${p}% scored`}><span style={{ width: `${p}%` }} /></span>
        <span className="meter-num">{p}%</span>
      </td>
      {a.examAttempted ? (
        <td className={`num ${pm > TARGET_PER_MARK ? 'slow' : ''}`} title={pm > TARGET_PER_MARK ? 'Slower than 45s per mark' : 'Within 45s per mark'}>
          {Math.round(pm)}s{pm > TARGET_PER_MARK ? ' ▲' : ''}
        </td>
      ) : <td className="num muted" title="No Exam questions">—</td>}
      <td className="num">{formatDuration(a.seconds)}</td>
    </>
  )
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="card tile">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  )
}

function Segmented<T extends string>({ options, value, onChange, label }: {
  options: { id: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

const round1 = (n: number) => Math.round(n * 10) / 10
