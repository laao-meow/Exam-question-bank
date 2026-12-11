import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { EventEditor, type NewEvent } from '../components/EventEditor'
import { db, getSettings, live, saveSettings, stamp, type Base, type CalEvent, type Subject, type Todo } from '../db'
import { useCountedAttempts } from '../lib/attempts'
import { DAY_MS, addDays, atTime, dayLabel, isoDate, parseDate, relativeDay, startOfDay, timeLabel, today, useNow } from '../lib/dates'
import { isCardDue, liveCards, useFlashAttempts } from '../lib/flashcards'
import { syncGoogle } from '../lib/google'
import { isDue } from '../lib/reviews'
import { go } from '../lib/router'
import { dailyTotals, streaks } from '../lib/stats'
import { covers, eventColor } from '../lib/events'
import { MonthGrid } from './Calendar'

type Editing = { event?: CalEvent; draft?: NewEvent & { exam?: boolean } }

const useSubjects = () => useLiveQuery(async () => new Map(live(await db.subjects.toArray()).map((s) => [s.id, s])), []) ?? new Map<string, Subject>()

/** Home: exam countdown, calendar + the day's plan, what to study, to-do lists and a Strava shortcut. */
export function Home() {
  const now = useNow()
  const [editing, setEditing] = useState<Editing>()
  return (
    <div className="stack home">
      <div className="home-head">
        <div>
          <h1>Home</h1>
          <p className="muted">{dayLabel(now, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <span className="spacer" />
        <Streak />
      </div>
      <ExamCountdown now={now} onOpen={setEditing} />
      <div className="home-grid">
        <Plan onOpen={setEditing} />
        <div className="stack">
          <StudyToday />
          <Todos />
          <Training />
        </div>
      </div>
      {editing && <EventEditor {...editing} onClose={() => setEditing(undefined)} />}
    </div>
  )
}

function Streak() {
  const attempts = useCountedAttempts()
  const flash = useFlashAttempts()
  const streak = useMemo(() => attempts && flash ? streaks(dailyTotals([...attempts, ...flash])) : undefined, [attempts, flash])
  if (!streak) return null
  return (
    <span className="home-streak" title={`Longest: ${streak.longest} days`}>
      🔥 <strong>{streak.current}</strong> day streak
      {streak.current > 0 && !streak.doneToday && <span className="muted"> · do a question today to keep it</span>}
    </span>
  )
}

/* ---------- Exam countdown ---------- */

function ExamCountdown({ now, onOpen }: { now: number; onOpen: (e: Editing) => void }) {
  const exams = useLiveQuery(async () => live(await db.events.toArray()).filter((e) => e.exam && e.end > Date.now()).sort((a, b) => a.start - b.start), [now])
  const subjects = useSubjects()
  if (!exams) return <div className="card exam-hero" />
  const addExam = () => {
    const day = addDays(today(), 1)
    onOpen({ draft: { start: atTime(day, '09:00'), end: atTime(day, '11:00'), allDay: false, exam: true } })
  }
  const next = exams[0]
  if (!next) {
    return (
      <div className="card exam-hero">
        <div className="exam-big">
          <span className="exam-lead">No exams on the clock</span>
          <span className="exam-sub">Add an exam, or open any calendar event and switch on “Exam”, to start the countdown.</span>
        </div>
        <div className="row-buttons"><button className="exam-add" onClick={addExam}>+ Add exam</button></div>
      </div>
    )
  }
  const days = Math.round((startOfDay(next.start) - today()) / DAY_MS)
  const ms = next.start - now
  const [big, unit] = days > 0 ? [days, days === 1 ? 'day' : 'days']
    : ms > 0 && !next.allDay ? [Math.floor(ms / 3_600_000), Math.floor(ms / 3_600_000) === 1 ? 'hour' : 'hours'] : ['Today', '']
  return (
    <div className="card exam-hero">
      <button className="exam-big" onClick={() => onOpen({ event: next })}>
        <span className="exam-lead">{next.title} in</span>
        <span><strong className="exam-num">{big}</strong>{unit && <span className="exam-unit">{unit}</span>}</span>
        <span className="exam-sub">
          {days > 0 && !next.allDay && ms > 0 && `${Math.floor((ms % DAY_MS) / 3_600_000)} h ${Math.floor((ms % 3_600_000) / 60_000)} min · `}
          {days === 0 && ms > 0 && !next.allDay && `${Math.floor((ms % 3_600_000) / 60_000)} min · `}
          {dayLabel(next.start, { weekday: 'long', day: 'numeric', month: 'long' })}{!next.allDay && ` at ${timeLabel(next.start)}`}
        </span>
      </button>
      <div className="exam-list">
        {exams.map((e, i) => {
          const d = Math.round((startOfDay(e.start) - today()) / DAY_MS)
          const subject = e.subjectId ? subjects.get(e.subjectId) : undefined
          return (
            <button key={e.id} className={`exam-card ${i === 0 ? 'next' : ''}`} onClick={() => onOpen({ event: e })}>
              <strong>{e.title}</strong>
              <span className="exam-meta">{dayLabel(e.start)}{!e.allDay && `, ${timeLabel(e.start)}`}{subject && ` · ${subject.name}`}</span>
              <span className="exam-days">{d <= 0 ? 'Today' : `${d} ${d === 1 ? 'day' : 'days'}`}</span>
              {/* Fills up over the last 60 days. */}
              <span className="exam-bar"><span style={{ width: `${Math.max(4, Math.min(100, 100 - (d / 60) * 100))}%` }} /></span>
            </button>
          )
        })}
        <button className="exam-card exam-new" onClick={addExam}>+ Add exam</button>
      </div>
    </div>
  )
}

/* ---------- Calendar + the day's plan ---------- */

function Plan({ onOpen }: { onOpen: (e: Editing) => void }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime() })
  const [day, setDay] = useState(today)
  const gridStart = useMemo(() => { const d = new Date(month); return addDays(month, -((d.getDay() + 6) % 7)) }, [month])
  const to = addDays(gridStart, 42)
  const from = Math.min(gridStart, day)
  const until = Math.max(to, addDays(day, 1))
  const events = useLiveQuery(async () => live(await db.events.where('start').below(until).toArray())
    .filter((e) => e.end > from).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start), [from, until]) ?? []
  const subjects = useSubjects()
  useEffect(() => { void syncGoogle({ from, to: until }) }, [from, until])

  const shift = (n: number) => setMonth(new Date(new Date(month).setMonth(new Date(month).getMonth() + n)).getTime())
  const pick = (d: number) => {
    setDay(d)
    const m = new Date(d)
    setMonth(new Date(m.getFullYear(), m.getMonth(), 1).getTime())
  }
  const dayEvents = events.filter((e) => covers(e, day))

  return (
    <div className="card stack tight home-plan">
      <div className="home-card-head">
        <h2>{new Date(month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
        <span className="spacer" />
        <button className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}>‹</button>
        <button className="ghost small" onClick={() => pick(today())}>Today</button>
        <button className="icon-btn" aria-label="Next month" onClick={() => shift(1)}>›</button>
      </div>
      <MonthGrid month={month} gridStart={gridStart} events={events.filter((e) => e.important || e.exam)} subjects={subjects} onDay={pick} selected={day} />
      <p className="muted small">The month shows ⭐ starred events and exams. Tap a day for its full plan.</p>
      <div className="home-card-head day-head">
        <h2>{day === today() ? 'Today' : dayLabel(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
        {day !== today() && <span className="muted small">{relativeDay(day)}</span>}
        <span className="spacer" />
        <button className="primary small" onClick={() => onOpen({ draft: { start: atTime(day, '09:00'), end: atTime(day, '10:00'), allDay: false } })}>+ Add</button>
      </div>
      {dayEvents.length ? (
        <ul className="plan-list">
          {dayEvents.map((e) => {
            const subject = e.subjectId ? subjects.get(e.subjectId)?.name : undefined
            return (
              <li key={e.id}>
                <button className="plan-item" onClick={() => onOpen({ event: e })}>
                  <span className="plan-time">{e.allDay ? 'All day' : `${timeLabel(Math.max(e.start, day))} – ${timeLabel(Math.min(e.end, addDays(day, 1)))}`}</span>
                  <span className="plan-dot" style={{ background: eventColor(e, subjects) }} />
                  <span className="plan-text">
                    <strong>{e.title}{e.exam && <span className="exam-tag">Exam</span>}{e.important && ' ★'}</strong>
                    {(subject || e.srNote) && (
                      <span className="muted small">
                        {subject}
                        {e.srNote && `${subject ? ' · ' : ''}🔁 ${e.srNote.split('\n').map((l) => l.replace('Spaced repetition due: ', '')).join(', ')}`}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : <p className="muted plan-empty">Nothing planned. Tap + Add to schedule a study block, a workout or a reminder.</p>}
      <a className="small" href="#/calendar">Open the full Calendar ›</a>
    </div>
  )
}

/* ---------- What to study ---------- */

function StudyToday() {
  const data = useLiveQuery(async () => {
    const reviews = live(await db.reviews.toArray()).filter(isDue)
    const subcats = new Map(live(await db.subcategories.toArray()).map((s) => [s.id, s.name]))
    const subjects = new Map(live(await db.subjects.toArray()).map((s) => [s.id, s]))
    const cards = (await liveCards()).filter((c) => isCardDue(c)).length
    return {
      cards,
      topics: reviews.map((r) => ({ id: r.id, name: subcats.get(r.subcategoryId) ?? 'Topic', color: subjects.get(r.subjectId)?.color ?? '#2563eb', subject: subjects.get(r.subjectId)?.name ?? '' })),
    }
  }, [])
  return (
    <div className="card stack tight">
      <h2>Study today</h2>
      {data && (
        <>
          {data.topics.length ? (
            <ul className="study-list">
              {data.topics.slice(0, 5).map((t) => (
                <li key={t.id}><span className="plan-dot" style={{ background: t.color }} /><span>{t.name}<span className="muted small"> · {t.subject}</span></span></li>
              ))}
              {data.topics.length > 5 && <li className="muted small">+{data.topics.length - 5} more topics</li>}
            </ul>
          ) : <p className="muted small">No spaced repetition topics due today.</p>}
          <div className="study-buttons">
            <button className="primary" onClick={() => go('practice')}>▶ Practise</button>
            <button onClick={() => go('review')}>🔁 Reviews{data.topics.length ? ` · ${data.topics.length} due` : ''}</button>
            <button onClick={() => go('flashcards')}>❏ Flashcards{data.cards ? ` · ${data.cards} due` : ''}</button>
          </div>
        </>
      )}
    </div>
  )
}

/* ---------- To-do lists ---------- */

const DEFAULT_LISTS = ['Study', 'Life']
const LIST_KEY = 'qb.todoList'

function Todos() {
  const lists = useLiveQuery(async () => {
    const l = (await getSettings()).todoLists
    return l?.length ? l : DEFAULT_LISTS
  }, []) ?? DEFAULT_LISTS
  const todos = useLiveQuery(async () => live(await db.todos.toArray()), []) ?? []
  const [stored, setStored] = useState(() => localStorage.getItem(LIST_KEY) ?? '')
  const list = lists.includes(stored) ? stored : lists[0]
  const pickList = (n: string) => { localStorage.setItem(LIST_KEY, n); setStored(n) }

  const [text, setText] = useState('')
  const [due, setDue] = useState('')
  const [editingId, setEditingId] = useState<string>()
  const [newList, setNewList] = useState<string>()
  const [undo, setUndo] = useState<{ ids: string[]; label: string }>()
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    await db.todos.add(stamp<Omit<Todo, keyof Base>>({ list, text: text.trim(), done: false, ...(due ? { due } : {}) }))
    setText('')
    setDue('')
  }
  const update = (t: Todo, changes: Partial<Todo>) => db.todos.update(t.id, { ...changes, updatedAt: Date.now() })
  const remove = async (items: Todo[], label: string) => {
    for (const t of items) await update(t, { deleted: 1 })
    setUndo({ ids: items.map((t) => t.id), label })
    clearTimeout(undoTimer.current)
    undoTimer.current = setTimeout(() => setUndo(undefined), 6000)
  }
  const restore = async () => {
    if (!undo) return
    for (const id of undo.ids) await db.todos.update(id, { deleted: 0, updatedAt: Date.now() })
    setUndo(undefined)
  }
  const createList = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = newList?.trim().slice(0, 40)
    if (!n) return
    if (!lists.includes(n)) await saveSettings({ todoLists: [...lists, n] })
    pickList(n)
    setNewList(undefined)
  }

  const mine = todos.filter((t) => t.list === list)
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? '9').localeCompare(b.due ?? '9') || a.createdAt - b.createdAt)
  const left = mine.filter((t) => !t.done).length

  return (
    <div className="card stack tight">
      <div className="home-card-head">
        <h2>To-do</h2>
        <span className="spacer" />
        <button className="ghost small" onClick={() => setNewList(newList === undefined ? '' : undefined)}>+ New list</button>
      </div>
      {newList !== undefined && (
        <form className="todo-form" onSubmit={createList}>
          <input aria-label="New list name" placeholder="List name, e.g. Uni applications" value={newList} onChange={(e) => setNewList(e.target.value)} autoFocus />
          <button className="primary" type="submit">Create</button>
        </form>
      )}
      <div className="segmented todo-tabs" role="tablist">
        {lists.map((n) => {
          const c = todos.filter((t) => t.list === n && !t.done).length
          return <button key={n} role="tab" aria-selected={n === list} className={n === list ? 'on' : ''} onClick={() => pickList(n)}>{n}{c ? ` · ${c}` : ''}</button>
        })}
      </div>
      <form className="todo-form" onSubmit={add}>
        <input aria-label="New task" placeholder={`Add to ${list}`} value={text} onChange={(e) => setText(e.target.value)} />
        <input aria-label="Due date (optional)" type="date" value={due} onChange={(e) => setDue(e.target.value)} className="todo-due-input" />
        <button className="primary" type="submit">Add</button>
      </form>
      {mine.length ? (
        <ul className="todo-list">
          {mine.map((t) => (
            <li key={t.id} className={t.done ? 'done' : ''}>
              <input type="checkbox" checked={t.done} aria-label={`Done: ${t.text}`} onChange={(e) => void update(t, { done: e.target.checked })} />
              {editingId === t.id ? (
                <TodoEdit todo={t} onDone={(changes) => { setEditingId(undefined); if (changes) void update(t, changes) }} />
              ) : (
                <button className="todo-text" onClick={() => setEditingId(t.id)} title="Tap to edit">{t.text}</button>
              )}
              {t.due && editingId !== t.id && <DueChip due={t.due} done={t.done} />}
              <button className="icon-btn todo-x" aria-label={`Remove ${t.text}`} onClick={() => void remove([t], t.text)}>×</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted small">Nothing on “{list}”. Add your first task above.</p>}
      <div className="row-buttons small muted">
        <span>{left} to do{mine.length > left ? ` · ${mine.length - left} done` : ''}</span>
        <span className="spacer" />
        {mine.length > left && <button className="ghost small" onClick={() => void remove(mine.filter((t) => t.done), 'done tasks')}>Clear done</button>}
        {!mine.length && lists.length > 1 && <button className="ghost small" onClick={() => void saveSettings({ todoLists: lists.filter((n) => n !== list) })}>Delete this list</button>}
      </div>
      {undo && (
        <div className="toast" role="status">
          <span>Removed “{undo.label}”</span>
          <button className="small" onClick={() => void restore()}>Undo</button>
        </div>
      )}
    </div>
  )
}

function TodoEdit({ todo, onDone }: { todo: Todo; onDone: (changes?: Partial<Todo>) => void }) {
  const [text, setText] = useState(todo.text)
  const [due, setDue] = useState(todo.due ?? '')
  const save = (e?: React.FormEvent) => {
    e?.preventDefault()
    onDone(text.trim() ? { text: text.trim(), due: due || undefined } : undefined)
  }
  return (
    <form className="todo-form todo-edit" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && onDone()}>
      <input aria-label="Task" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      <input aria-label="Due date" type="date" value={due} onChange={(e) => setDue(e.target.value)} className="todo-due-input" />
      <button className="primary small" type="submit">Save</button>
    </form>
  )
}

function DueChip({ due, done }: { due: string; done: boolean }) {
  const day = parseDate(due)
  const n = Math.round((day - today()) / DAY_MS)
  const label = Math.abs(n) <= 1 ? relativeDay(day).replace(/^./, (c) => c.toUpperCase()) : dayLabel(day, { day: 'numeric', month: 'short' })
  return <span className={`due-chip ${done ? '' : n < 0 ? 'late' : n <= 2 ? 'soon' : ''}`} title={isoDate(day)}>{label}</span>
}

/* ---------- Training ---------- */

function Training() {
  return (
    <div className="card stack tight">
      <h2>Training</h2>
      <p className="muted small">Your runs, rides and workouts are on Strava.</p>
      <div className="row-buttons">
        <a className="btn strava-btn" href="https://www.strava.com/dashboard" target="_blank" rel="noopener noreferrer">Open Strava</a>
      </div>
    </div>
  )
}
