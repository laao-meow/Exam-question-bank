import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { CategoryPicker } from '../components/CategoryPicker'
import { MultiCategoryPicker } from '../components/MultiCategoryPicker'
import { Modal } from '../components/Modal'
import { ImageStack, StoredImage } from '../components/StoredImage'
import { db, deleteQuestion, live, updateRecord, type Question } from '../db'
import { go } from '../lib/router'
import { formatSecs } from './AddQuestions'

/** Cards shown at once; more load on request so big banks stay quick on phones. */
const PAGE = 60

export function Library() {
  const [subjectId, setSubjectId] = useState('')
  const [subcategoryId, setSubcategoryId] = useState('')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<Question>()
  const [limit, setLimit] = useState(PAGE)

  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? []
  const subcats = useLiveQuery(() => db.subcategories.toArray(), []) ?? []
  const questions = useLiveQuery(async () => {
    let rows = await db.questions.toArray()
    rows = live(rows)
    if (subjectId) rows = rows.filter((q) => q.subjectId === subjectId)
    if (subcategoryId) rows = rows.filter((q) => q.subcategoryIds.includes(subcategoryId))
    return rows.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
  }, [subjectId, subcategoryId])

  const nameOf = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? '—'
  const colorOf = (id: string) => subjects.find((s) => s.id === id)?.color ?? '#888'
  const shown = (questions ?? []).filter((q) => q.label.toLowerCase().includes(search.toLowerCase()))
  const totalMarks = shown.reduce((n, q) => n + q.marks, 0)

  return (
    <div className="stack">
      <div className="card filters">
        <CategoryPicker allowAll subjectId={subjectId} subcategoryId={subcategoryId} onChange={(s, c) => { setSubjectId(s); setSubcategoryId(c); setLimit(PAGE) }} />
        <label>
          <span>Search</span>
          <input value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE) }} placeholder="Paper or question number" />
        </label>
      </div>
      {questions && (
        <p className="muted">{shown.length} question{shown.length === 1 ? '' : 's'} · {totalMarks} marks</p>
      )}
      {questions && !questions.length && (
        <div className="card empty">
          <p>No questions yet.</p>
          <button className="primary" onClick={() => go('add')}>Add questions</button>
        </div>
      )}
      <div className="q-grid">
        {shown.slice(0, limit).map((q) => (
          <button key={q.id} className="q-card" onClick={() => setOpen(q)}>
            <div className="q-thumb">{q.questionImageIds[0] && <StoredImage id={q.questionImageIds[0]} />}</div>
            <div className="q-meta">
              <strong>{q.label}</strong>
              <span className="chip" style={{ '--c': colorOf(q.subjectId) } as React.CSSProperties}>
                {nameOf(subjects, q.subjectId)} › {q.subcategoryIds.map((id) => nameOf(subcats, id)).join(', ')}
              </span>
              <span className="muted small">{q.marks} mark{q.marks === 1 ? '' : 's'} · {formatSecs(q.marks * 45)}</span>
            </div>
          </button>
        ))}
      </div>
      {shown.length > limit && (
        <button className="block" onClick={() => setLimit((n) => n + PAGE)}>
          Show more ({shown.length - limit} left)
        </button>
      )}
      {open && <QuestionDetail question={open} onClose={() => setOpen(undefined)} />}
    </div>
  )
}

function QuestionDetail({ question, onClose }: { question: Question; onClose: () => void }) {
  const q = useLiveQuery(() => db.questions.get(question.id), [question.id]) ?? question
  const [showScheme, setShowScheme] = useState(false)
  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState(q.label)
  const [marks, setMarks] = useState(String(q.marks))
  const [subjectId, setSubjectId] = useState(q.subjectId)
  const [subcategoryIds, setSubcategoryIds] = useState(q.subcategoryIds)

  const marksNum = Number(marks)
  const valid = label.trim() && Number.isInteger(marksNum) && marksNum >= 1 && subjectId && subcategoryIds.length > 0

  const save = async () => {
    if (!valid) return
    await updateRecord('questions', q.id, { label: label.trim(), marks: marksNum, subjectId, subcategoryIds })
    setEditing(false)
  }
  const remove = async () => {
    if (!confirm(`Delete “${q.label}”? Its past attempts stay in your stats.`)) return
    await deleteQuestion(q.id)
    onClose()
  }

  return (
    <Modal title={q.label} onClose={onClose} wide>
      {editing ? (
        <div className="stack">
          <label><span>Name</span><input value={label} onChange={(e) => setLabel(e.target.value)} /></label>
          <label><span>Total marks</span><input value={marks} inputMode="numeric" onChange={(e) => setMarks(e.target.value.replace(/\D/g, ''))} /></label>
          <MultiCategoryPicker subjectId={subjectId} subcategoryIds={subcategoryIds} onChange={(s, c) => { setSubjectId(s); setSubcategoryIds(c) }} />
          <div className="row-buttons">
            <button className="primary" disabled={!valid} onClick={save}>Save changes</button>
            <button className="ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="row-buttons">
          <span className="muted">{q.marks} mark{q.marks === 1 ? '' : 's'} · {formatSecs(q.marks * 45)}</span>
          <span className="spacer" />
          <button className="ghost" onClick={() => setEditing(true)}>Edit</button>
          <button className="ghost danger" onClick={remove}>Delete</button>
        </div>
      )}
      <ImageStack ids={q.questionImageIds} label="Question" />
      <button className="block" onClick={() => setShowScheme((s) => !s)}>
        {showScheme ? 'Hide mark scheme' : 'Show mark scheme'}
      </button>
      {showScheme && (
        <div className="scheme">
          <ImageStack ids={q.schemeImageIds} label="Mark scheme" />
        </div>
      )}
    </Modal>
  )
}
