import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { CategoryPicker } from '../components/CategoryPicker'
import { ExamBadge, ExamToggle, KIND_LABELS, type KindFilter } from '../components/ExamToggle'
import { MultiCategoryPicker } from '../components/MultiCategoryPicker'
import { Modal } from '../components/Modal'
import { ImageStack, StoredImage } from '../components/StoredImage'
import { db, deleteQuestion, isExam, live, updateRecord, type Question } from '../db'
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
  const [kind, setKind] = useState<KindFilter>('all')
  // Select mode: tap cards to tick them, then mark them all as Exam / Non official at once.
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)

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
  const shown = (questions ?? []).filter(
    (q) => q.label.toLowerCase().includes(search.toLowerCase()) && (kind === 'all' || isExam(q) === (kind === 'exam')),
  )
  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const stopSelecting = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const markSelected = async (official: boolean) => {
    // Non official questions added without marks can't become Exam questions until they have some.
    const noMarks = official ? (questions ?? []).filter((q) => selected.has(q.id) && !(q.marks >= 1)) : []
    setBulkBusy(true)
    try {
      await db.transaction('rw', db.questions, async () => {
        for (const id of selected) if (!noMarks.some((q) => q.id === id)) await updateRecord('questions', id, { official })
      })
      stopSelecting()
      if (noMarks.length) {
        alert(`${noMarks.length} question${noMarks.length === 1 ? ' has' : 's have'} no marks yet, so ${noMarks.length === 1 ? 'it was' : 'they were'} left as Non official. Open ${noMarks.length === 1 ? 'it' : 'each one'}, tap Edit, choose Exam and enter the total marks.`)
      }
    } finally {
      setBulkBusy(false)
    }
  }
  const allShownSelected = shown.length > 0 && shown.every((q) => selected.has(q.id))
  const totalMarks = shown.reduce((n, q) => n + (isExam(q) ? q.marks : 0), 0)

  return (
    <div className="stack">
      <div className="card filters three">
        <CategoryPicker allowAll subjectId={subjectId} subcategoryId={subcategoryId} onChange={(s, c) => { setSubjectId(s); setSubcategoryId(c); setLimit(PAGE) }} />
        <label>
          <span>Search</span>
          <input value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE) }} placeholder="Paper or question number" />
        </label>
        <label>
          <span>Type</span>
          <select value={kind} onChange={(e) => { setKind(e.target.value as KindFilter); setLimit(PAGE) }}>
            {(Object.keys(KIND_LABELS) as KindFilter[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </select>
        </label>
      </div>
      {questions && !selecting && (
        <div className="bulk-bar">
          <p className="muted">{shown.length} question{shown.length === 1 ? '' : 's'} · {totalMarks} mark{totalMarks === 1 ? '' : 's'}</p>
          <span className="spacer" />
          {shown.length > 0 && <button className="ghost" onClick={() => setSelecting(true)}>Select</button>}
        </div>
      )}
      {selecting && (
        <div className="card bulk-bar">
          <strong>{selected.size} selected</strong>
          <button className="ghost" onClick={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((q) => q.id)))}>
            {allShownSelected ? 'Clear' : `Select all ${shown.length}`}
          </button>
          <span className="spacer" />
          <button className="primary" disabled={!selected.size || bulkBusy} onClick={() => markSelected(true)}>Mark as Exam</button>
          <button disabled={!selected.size || bulkBusy} onClick={() => markSelected(false)}>Mark as Non official</button>
          <button className="ghost" onClick={stopSelecting}>Done</button>
        </div>
      )}
      {questions && !questions.length && (
        <div className="card empty">
          <p>No questions yet.</p>
          <button className="primary" onClick={() => go('add')}>Add questions</button>
        </div>
      )}
      <div className="q-grid">
        {shown.slice(0, limit).map((q) => (
          <div key={q.id} className="q-card-wrap">
          <button
            className={`q-card ${selecting && selected.has(q.id) ? 'selected' : ''}`}
            aria-pressed={selecting ? selected.has(q.id) : undefined}
            onClick={() => (selecting ? toggle(q.id) : setOpen(q))}
          >
            <div className="q-thumb">{q.questionImageIds[0] && <StoredImage id={q.questionImageIds[0]} />}</div>
            <div className="q-meta">
              <strong>{q.label}</strong>
              <ExamBadge official={isExam(q)} />
              <span className="chip" style={{ '--c': colorOf(q.subjectId) } as React.CSSProperties}>
                {nameOf(subjects, q.subjectId)} › {q.subcategoryIds.map((id) => nameOf(subcats, id)).join(', ')}
              </span>
              <span className="muted small">{markLine(q)}</span>
            </div>
          </button>
          {selecting && <span className={`q-check ${selected.has(q.id) ? 'on' : ''}`}>{selected.has(q.id) ? '✓' : ''}</span>}
          </div>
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
  const [marks, setMarks] = useState(q.marks >= 1 ? String(q.marks) : '')
  const [subjectId, setSubjectId] = useState(q.subjectId)
  const [subcategoryIds, setSubcategoryIds] = useState(q.subcategoryIds)
  const [official, setOfficial] = useState(isExam(q))

  const marksNum = Number(marks)
  const marksOk = !official || (Number.isInteger(marksNum) && marksNum >= 1)
  const valid = label.trim() && marksOk && subjectId && subcategoryIds.length > 0

  const save = async () => {
    if (!valid) return
    // Non official questions keep any marks they had, in case they're switched back to Exam later.
    await updateRecord('questions', q.id, { label: label.trim(), marks: official ? marksNum : q.marks, subjectId, subcategoryIds, official })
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
          <ExamToggle value={official} onChange={setOfficial} />
          {official ? (
            <label><span>Total marks</span><input value={marks} inputMode="numeric" placeholder="e.g. 6" onChange={(e) => setMarks(e.target.value.replace(/\D/g, ''))} /></label>
          ) : <p className="muted small">Non official questions have no marks or timer: you just mark them correct or incorrect.</p>}
          {!marksOk && <p className="muted small">Enter the total marks to save this as an Exam question.</p>}
          <MultiCategoryPicker subjectId={subjectId} subcategoryIds={subcategoryIds} onChange={(s, c) => { setSubjectId(s); setSubcategoryIds(c) }} />
          <div className="row-buttons">
            <button className="primary" disabled={!valid} onClick={save}>Save changes</button>
            <button className="ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="row-buttons">
          <ExamBadge official={isExam(q)} />
          <span className="muted">{markLine(q)}</span>
          <span className="spacer" />
          <button className="ghost" onClick={() => { setOfficial(isExam(q)); setEditing(true) }}>Edit</button>
          <button className="ghost danger" onClick={remove}>Delete</button>
        </div>
      )}
      <ImageStack ids={q.questionImageIds} label="Question" />
      <PastMistakes question={q} />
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

/** "6 marks · 4:30" for Exam questions; non official ones are only marked correct or incorrect. */
function markLine(q: Question) {
  if (!isExam(q)) return 'Correct / incorrect · no timer'
  return `${q.marks} mark${q.marks === 1 ? '' : 's'} · ${formatSecs(q.marks * 45)}`
}

/** Mistakes on this question where Pencil writing was saved, newest first. */
function PastMistakes({ question }: { question: Question }) {
  const rows = useLiveQuery(
    async () => live(await db.attempts.where('questionId').equals(question.id).toArray()).filter((a) => a.workImageId).sort((a, b) => b.at - a.at),
    [question.id],
  )
  const [open, setOpen] = useState(false)
  if (!rows?.length) return null
  return (
    <div className="card stack tight">
      <button className="block" onClick={() => setOpen((o) => !o)}>
        {open ? 'Hide' : 'Show'} your past mistakes ({rows.length})
      </button>
      {open && (
        <div className="past-mistakes">
          {rows.map((a) => (
            <div key={a.id} className="stack tight">
              <span className="muted small">
                {new Date(a.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} ·{' '}
                {a.official === false ? 'Incorrect' : `${a.marksScored}/${a.marksAvailable} marks`}
              </span>
              <StoredImage id={a.workImageId!} alt="Your writing on this question" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
