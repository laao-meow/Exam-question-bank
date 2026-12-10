import { bySpecOrder } from '../lib/specPresets'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { ExamToggle, type KindFilter } from '../components/ExamToggle'
import { MultiCategoryPicker } from '../components/MultiCategoryPicker'
import { ImageStack } from '../components/StoredImage'
import { Scratchpad, clearScratch, type ScratchHandle } from '../components/Scratchpad'
import { db, getSettings, isExam, live, stamp, uid, updateRecord, type Attempt, type Question, type Subcategory } from '../db'
import { go } from '../lib/router'
import { countAttempts } from '../lib/stats'
import { allowedSeconds, chooseNext, subcategoryPool } from '../lib/weighting'
import { formatSecs } from './AddQuestions'

interface SessionTotals {
  count: number
  scored: number
  available: number
  seconds: number
  /** Non official questions: how many done and how many correct (missing in older saved sessions). */
  nonCount?: number
  correct?: number
}

/** Everything about the session in progress; saved so a reload or app switch doesn't lose it. */
interface Active {
  subjectId: string
  /** What the user picked; empty means every subcategory of the subject. */
  picked: string[]
  /** Exam only / Non official only / all (missing in sessions saved before this existed = all). */
  kind?: KindFilter
  questionId: string
  phase: 'question' | 'marking'
  /** Timer time banked before the current run (ms). */
  elapsedMs: number
  /** When the timer last started, or null while paused/stopped. */
  runningSince: number | null
  recent: string[]
  totals: SessionTotals
  /** Counts questions shown, so the writing area starts fresh even if the same question comes again. */
  seq?: number
}

const KEY = 'qb.activeSession'
const loadActive = (): Active | undefined => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined
  } catch {
    return undefined
  }
}

export function Practice() {
  const [active, setActiveState] = useState<Active | undefined>(loadActive)
  const [summary, setSummary] = useState<SessionTotals>()
  const setActive = (a: Active | undefined) => {
    if (a) localStorage.setItem(KEY, JSON.stringify(a))
    else localStorage.removeItem(KEY)
    setActiveState(a)
  }

  if (summary) return <Summary totals={summary} onDone={() => setSummary(undefined)} />
  if (active) {
    return (
      <Session
        active={active}
        setActive={setActive}
        onEnd={(t) => {
          setActive(undefined)
          setSummary(t)
        }}
      />
    )
  }
  return <Setup onStart={setActive} />
}

/* ---------------- Setup ---------------- */

async function loadPool(subjectId: string, picked: string[], kind: KindFilter = 'all') {
  const subcats = live(await db.subcategories.where('subjectId').equals(subjectId).toArray()).sort(bySpecOrder)
  const ids = picked.length ? picked : subcats.map((s) => s.id)
  const all = live(await db.questions.where('subjectId').equals(subjectId).toArray())
  const questions = all.filter((q) =>
    q.subcategoryIds.some((c) => ids.includes(c)) && (kind === 'all' || isExam(q) === (kind === 'exam')),
  )
  // Non official attempts count as correct (1/1) or incorrect (0/1) with no time limit.
  const attempts = countAttempts(live(await db.attempts.where('subjectId').equals(subjectId).toArray()), all)
  return { subcats, ids, questions, attempts, settings: await getSettings() }
}

async function pickNext(subjectId: string, picked: string[], recent: string[], kind?: KindFilter): Promise<Question | undefined> {
  const { ids, questions, attempts, settings } = await loadPool(subjectId, picked, kind)
  // Avoid repeating the last few, scaled to how many questions there are.
  const avoid = recent.slice(-Math.min(5, Math.floor(questions.length / 2)))
  return chooseNext({ questions, attempts, subcategoryIds: ids, weights: settings, avoid })
}

function Setup({ onStart }: { onStart: (a: Active) => void }) {
  const [subjectId, setSubjectId] = useState(() => localStorage.getItem('qb.lastSubject') ?? '')
  const [picked, setPicked] = useState<string[]>([])
  // Off = Exam questions only. Remembered between visits.
  const [includeNon, setIncludeNonState] = useState(() => localStorage.getItem('qb.includeNonOfficial') !== '0')
  const setIncludeNon = (v: boolean) => {
    localStorage.setItem('qb.includeNonOfficial', v ? '1' : '0')
    setIncludeNonState(v)
  }
  const kind: KindFilter = includeNon ? 'all' : 'exam'
  const [error, setError] = useState<string>()

  const info = useLiveQuery(async () => {
    if (!subjectId || !(await db.subjects.get(subjectId))) return undefined
    const { subcats, ids, questions, attempts, settings } = await loadPool(subjectId, picked, kind)
    const pool = subcategoryPool(ids, questions, attempts, settings)
    return { subcats, pool, questionCount: questions.length }
  }, [subjectId, picked.join(), kind])

  const start = async () => {
    setError(undefined)
    const q = await pickNext(subjectId, picked, [], kind)
    if (!q) return setError('There are no questions in that selection yet.')
    localStorage.setItem('qb.lastSubject', subjectId)
    onStart({
      subjectId,
      picked,
      kind,
      questionId: q.id,
      phase: 'question',
      elapsedMs: 0,
      runningSince: Date.now(),
      recent: [q.id],
      totals: { count: 0, scored: 0, available: 0, seconds: 0 },
    })
  }

  const name = (id: string) => info?.subcats.find((s) => s.id === id)?.name ?? '—'

  return (
    <div className="stack narrow">
      <h1>Practice</h1>
      <div className="card stack">
        <MultiCategoryPicker
          subjectId={subjectId}
          subcategoryIds={picked}
          allowCreate={false}
          emptyHint="None picked: questions come from every subcategory of this subject."
          onChange={(s, c) => {
            setSubjectId(s)
            setPicked(c)
          }}
        />
        <label className="switch-row">
          <input type="checkbox" role="switch" checked={includeNon} onChange={(e) => setIncludeNon(e.target.checked)} />
          <span className="switch" aria-hidden="true" />
          <span>Include non official questions</span>
        </label>
        {!includeNon && <p className="muted small">Exam questions only.</p>}
        {info && (
          <p className="muted small">
            {info.questionCount} question{info.questionCount === 1 ? '' : 's'} available.
          </p>
        )}
        <button className="primary block big" disabled={!subjectId || !info?.questionCount} onClick={start}>
          Start
        </button>
        {error && <p className="error">{error}</p>}
      </div>
      {info && info.pool.length > 1 && (
        <div className="card stack tight">
          <h2>What comes up next</h2>
          <p className="muted small">Chance each subcategory is picked, based on your marks and timing so far.</p>
          {[...info.pool].sort((a, b) => b.chance - a.chance).map((p) => (
            <div key={p.subcategoryId} className="bar-row">
              <span className="bar-label">{name(p.subcategoryId)}</span>
              <span className="bar"><span style={{ width: `${p.chance * 100}%` }} /></span>
              <span className="bar-num">{Math.round(p.chance * 100)}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ---------------- Session ---------------- */

const elapsedOf = (a: Active, now = Date.now()) => a.elapsedMs + (a.runningSince ? now - a.runningSince : 0)

function Session({ active, setActive, onEnd }: {
  active: Active
  setActive: (a: Active) => void
  onEnd: (t: SessionTotals) => void
}) {
  const question = useLiveQuery(() => db.questions.get(active.questionId), [active.questionId])
  const subcats = useLiveQuery(() => db.subcategories.toArray(), []) ?? []
  const [, tick] = useState(0)
  const [score, setScore] = useState<number>()
  const [busy, setBusy] = useState(false)
  const scratch = useRef<ScratchHandle | null>(null)
  // Pencil writing on/off, remembered between questions and visits.
  const [writing, setWritingState] = useState(() => localStorage.getItem('qb.writing') === '1')
  const setWriting = (v: boolean) => {
    localStorage.setItem('qb.writing', v ? '1' : '0')
    setWritingState(v)
  }

  useEffect(() => {
    if (!active.runningSince) return
    const t = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(t)
  }, [active.runningSince])

  // The question vanished (deleted on another device): move on.
  useEffect(() => {
    if (question?.deleted) void next(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question])

  // Keep the writing toolbar just below the sticky timer bar.
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const set = () => document.documentElement.style.setProperty('--session-bar-h', `${(parseFloat(getComputedStyle(el).top) || 0) + el.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    window.addEventListener('resize', set)
    return () => { ro.disconnect(); window.removeEventListener('resize', set) }
  })

  // Switching the question between Exam and Non official changes how it's marked: start the marking over.
  const kindNow = question ? `${isExam(question)}:${question.marks}` : ''
  useEffect(() => setScore(undefined), [kindNow])

  if (!question) return <p className="muted pad">Loading…</p>

  const exam = isExam(question)
  // Non official questions (and Exam ones still waiting for their marks) have no countdown;
  // the time is still recorded for the Stats total.
  const timed = exam && question.marks >= 1
  const allowed = timed ? allowedSeconds(question.marks) : 0
  const elapsed = elapsedOf(active) / 1000
  const remaining = allowed - elapsed
  const paused = active.phase === 'question' && !active.runningSince

  const pause = () => setActive({ ...active, elapsedMs: elapsedOf(active), runningSince: null })
  const resume = () => setActive({ ...active, runningSince: Date.now() })
  const reveal = () => {
    setScore(undefined)
    setActive({ ...active, phase: 'marking', elapsedMs: elapsedOf(active), runningSince: null })
  }

  async function next(record: boolean) {
    if (busy) return
    setBusy(true)
    try {
      let totals = active.totals
      if (record && question && score !== undefined && (!exam || timed)) {
        const secondsTaken = Math.round(active.elapsedMs / 1000)
        const marksAvailable = exam ? question.marks : 1
        // Mistakes keep a picture of any Pencil writing and are queued for Google Drive (unless turned off).
        const mistake = score < marksAvailable
        let workImageId: string | undefined
        if (mistake && scratch.current?.hasWriting()) {
          const blob = await scratch.current.exportImage().catch(() => null)
          if (blob) {
            workImageId = uid()
            await db.blobs.put({ id: workImageId, blob })
          }
        }
        const driveOn = (await getSettings()).driveUpload !== false
        const attempt: Attempt = stamp({
          questionId: question.id,
          subjectId: question.subjectId,
          subcategoryIds: question.subcategoryIds,
          marksAvailable,
          marksScored: score,
          secondsTaken,
          secondsAllowed: allowed,
          at: Date.now(),
          official: exam,
          ...(mistake ? { drive: driveOn ? 'pending' as const : 'off' as const, ...(workImageId ? { workImageId } : {}) } : {}),
        })
        await db.attempts.add(attempt)
        totals = exam
          ? { ...totals, count: totals.count + 1, scored: totals.scored + score, available: totals.available + marksAvailable, seconds: totals.seconds + secondsTaken }
          : { ...totals, count: totals.count + 1, nonCount: (totals.nonCount ?? 0) + 1, correct: (totals.correct ?? 0) + score, seconds: totals.seconds + secondsTaken }
      }
      const q = await pickNext(active.subjectId, active.picked, active.recent, active.kind)
      clearScratch()
      if (!q) return onEnd(totals)
      setScore(undefined)
      setActive({
        ...active,
        seq: (active.seq ?? 0) + 1,
        questionId: q.id,
        phase: 'question',
        elapsedMs: 0,
        runningSince: Date.now(),
        recent: [...active.recent, q.id].slice(-20),
        totals,
      })
      window.scrollTo({ top: 0 })
    } finally {
      setBusy(false)
    }
  }

  const tags = question.subcategoryIds.map((id) => subcats.find((s) => s.id === id)?.name).filter(Boolean).join(', ')
  const over = timed && remaining < 0
  const progress = timed ? Math.min(1, elapsed / allowed) : 0

  return (
    <div className="stack session">
      <div className="card session-bar" ref={bar}>
        <div className="session-info">
          <strong>{question.label}</strong>
          <span className="muted small">
            {/* Topics stay hidden until the answer is shown, so they don't give away what the question is about. */}
            {active.phase === 'marking' && tags ? `${tags} · ` : ''}
            {timed ? `${question.marks} mark${question.marks === 1 ? '' : 's'}` : exam ? 'Exam' : 'Non official · no timer'}
          </span>
        </div>
        {timed ? (
          <div className={`timer ${over ? 'over' : ''} ${paused ? 'paused' : ''}`} aria-live="off">
            {over ? `+${clock(-remaining)}` : clock(Math.ceil(remaining))}
            <span className="timer-sub">{over ? 'over time' : `of ${clock(allowed)}`}</span>
          </div>
        ) : <span className={`untimed ${paused ? 'paused' : ''}`}>{paused ? 'Paused' : ''}</span>}
        <div className="session-actions">
          {active.phase === 'question' && (
            paused
              ? <button className="primary" onClick={resume}>▶ Resume</button>
              : <button onClick={pause}>❚❚ Pause</button>
          )}
          <button className="ghost" onClick={() => { clearScratch(); onEnd(active.totals) }}>End</button>
        </div>
        {timed && <div className={`timer-bar ${over ? 'over' : ''}`}><span style={{ width: `${progress * 100}%` }} /></div>}
      </div>

      <div className={`card question-body ${paused ? 'blurred' : ''}`}>
        <Scratchpad
          key={active.seq ?? 0}
          questionId={question.id}
          imageIds={question.questionImageIds}
          writing={writing && !paused}
          onWritingChange={setWriting}
          handle={scratch}
        />
        {paused && <div className="paused-cover"><button className="primary big" onClick={resume}>▶ Resume</button></div>}
      </div>

      {active.phase === 'question' ? (
        <div className="row-buttons sticky-actions">
          <button className="ghost" disabled={busy} onClick={() => next(false)} title="Skip without recording">Skip</button>
          <span className="spacer" />
          <button className="primary big" onClick={reveal}>Show answer</button>
        </div>
      ) : (
        <>
          <div className="card scheme">
            <h2>Mark scheme</h2>
            <ImageStack ids={question.schemeImageIds} label="Mark scheme" />
          </div>
          <TopicEditor question={question} subcats={subcats} />
          <div className="card stack tight sticky-actions">
            {!exam ? (
              <>
                <h2>Did you get it right?</h2>
                <div className="mark-buttons correct-buttons">
                  <button className={score === 1 ? 'on' : ''} aria-pressed={score === 1} onClick={() => setScore(1)}>✓ Correct</button>
                  <button className={score === 0 ? 'on' : ''} aria-pressed={score === 0} onClick={() => setScore(0)}>✗ Incorrect</button>
                </div>
              </>
            ) : !timed ? (
              <MarksNeeded question={question} />
            ) : (
              <>
                <div className="row-buttons">
                  <h2>How many marks did you get?</h2>
                  <span className="spacer" />
                  <span className="muted small">
                    Time: {formatSecs(active.elapsedMs / 1000)}
                    {active.elapsedMs / 1000 > allowed && ` (${formatSecs(active.elapsedMs / 1000 - allowed)} over)`}
                  </span>
                </div>
                <MarkInput max={question.marks} value={score} onChange={setScore} />
              </>
            )}
            <button className="primary block big" disabled={score === undefined || busy} onClick={() => next(true)}>
              Save & next question
            </button>
          </div>
        </>
      )}
      <p className="muted small center">
        This session: {active.totals.count} done · {active.totals.scored}/{active.totals.available} marks
        {!!active.totals.nonCount && ` · ${active.totals.correct ?? 0}/${active.totals.nonCount} non official correct`}
      </p>
    </div>
  )
}

/** An Exam question with no marks yet (it was added as Non official): ask for them before it can be marked. */
function MarksNeeded({ question }: { question: Question }) {
  const [marks, setMarks] = useState('')
  const n = Number(marks)
  const ok = Number.isInteger(n) && n >= 1 && n <= 200
  return (
    <>
      <h2>This question has no marks yet</h2>
      <p className="muted small">Enter its total marks to save it as an Exam question, or switch it back to Non official above.</p>
      <div className="row-buttons">
        <input aria-label="Total marks" value={marks} inputMode="numeric" placeholder="e.g. 6" onChange={(e) => setMarks(e.target.value.replace(/\D/g, ''))} />
        <button disabled={!ok} onClick={() => updateRecord('questions', question.id, { marks: n })}>Save marks</button>
      </div>
    </>
  )
}

/** The question's topics, with buttons to remove one or add another (changes are saved straight away). */
function TopicEditor({ question, subcats }: { question: Question; subcats: Subcategory[] }) {
  const mine = live(subcats).filter((s) => s.subjectId === question.subjectId).sort(bySpecOrder)
  const tagged = question.subcategoryIds.map((id) => subcats.find((s) => s.id === id)).filter((s): s is Subcategory => !!s)
  const others = mine.filter((s) => !question.subcategoryIds.includes(s.id))
  const save = (ids: string[]) => updateRecord('questions', question.id, { subcategoryIds: ids })
  const last = question.subcategoryIds.length <= 1
  return (
    <div className="card stack tight">
      <ExamToggle label="Question type" value={isExam(question)} onChange={(official) => updateRecord('questions', question.id, { official })} />
      <h2>Topics</h2>
      <div className="topic-chips">
        {tagged.map((s) => (
          <span key={s.id} className="topic-chip">
            {s.name}
            <button
              type="button"
              disabled={last}
              title={last ? 'A question needs at least one topic' : `Remove “${s.name}”`}
              aria-label={`Remove topic ${s.name}`}
              onClick={() => save(question.subcategoryIds.filter((x) => x !== s.id))}
            >✕</button>
          </span>
        ))}
      </div>
      {others.length > 0 && (
        <select className="topic-add" value="" aria-label="Add a topic" onChange={(e) => e.target.value && save([...question.subcategoryIds, e.target.value])}>
          <option value="">+ Add a topic…</option>
          {others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
    </div>
  )
}

function MarkInput({ max, value, onChange }: { max: number; value?: number; onChange: (n: number) => void }) {
  if (max <= 20) {
    return (
      <div className="mark-buttons">
        {Array.from({ length: max + 1 }, (_, i) => (
          <button key={i} className={value === i ? 'on' : ''} aria-pressed={value === i} onClick={() => onChange(i)}>
            {i}
          </button>
        ))}
      </div>
    )
  }
  return (
    <label>
      <span>Marks (0–{max})</span>
      <input
        inputMode="numeric"
        value={value ?? ''}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ''))
          if (e.target.value === '') return
          onChange(Math.min(max, n))
        }}
      />
    </label>
  )
}

function Summary({ totals, onDone }: { totals: SessionTotals; onDone: () => void }) {
  const pct = totals.available ? Math.round((totals.scored / totals.available) * 100) : 0
  return (
    <div className="stack narrow">
      <h1>Session finished</h1>
      <div className="card summary-grid">
        <div><strong>{totals.count}</strong><span>questions</span></div>
        <div><strong>{totals.scored}/{totals.available}</strong><span>marks ({pct}%)</span></div>
        {!!totals.nonCount && <div><strong>{totals.correct ?? 0}/{totals.nonCount}</strong><span>non official correct</span></div>}
        <div><strong>{formatSecs(totals.seconds)}</strong><span>time</span></div>
      </div>
      <div className="row-buttons">
        <button className="primary" onClick={onDone}>Practise again</button>
        <button onClick={() => go('home')}>Home</button>
      </div>
    </div>
  )
}

function clock(secs: number) {
  const s = Math.floor(Math.max(0, secs))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

