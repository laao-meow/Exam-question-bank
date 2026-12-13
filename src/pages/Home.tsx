import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useRef, useState } from 'react'
import { db, getSettings, live, saveSettings, stamp, type Base, type Todo } from '../db'
import { useCountedAttempts } from '../lib/attempts'
import { DAY_MS, dayLabel, isoDate, parseDate, relativeDay, today, useNow } from '../lib/dates'
import { isDue } from '../lib/reviews'
import { go } from '../lib/router'
import { dailyTotals, streaks } from '../lib/stats'

/** Home: what to study, to-do lists and a Strava shortcut. */
export function Home() {
  const now = useNow()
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
      <StudyToday />
      <Todos />
      <Training />
    </div>
  )
}

function Streak() {
  const attempts = useCountedAttempts()
  const streak = useMemo(() => attempts ? streaks(dailyTotals(attempts)) : undefined, [attempts])
  if (!streak) return null
  return (
    <span className="home-streak" title={`Longest: ${streak.longest} days`}>
      🔥 <strong>{streak.current}</strong> day streak
      {streak.current > 0 && !streak.doneToday && <span className="muted"> · do a question today to keep it</span>}
    </span>
  )
}

/* ---------- What to study ---------- */

function StudyToday() {
  const data = useLiveQuery(async () => {
    const reviews = live(await db.reviews.toArray()).filter(isDue)
    const subcats = new Map(live(await db.subcategories.toArray()).map((s) => [s.id, s.name]))
    const subjects = new Map(live(await db.subjects.toArray()).map((s) => [s.id, s]))
    return {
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
