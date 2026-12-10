import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { ExamToggle } from '../components/ExamToggle'
import { MultiCategoryPicker } from '../components/MultiCategoryPicker'
import { SourceViewer, type ShownRegion } from '../components/SourceViewer'
import { db, deleteSource, live, stamp, type Question, type Region } from '../db'
import { cropRegions, forgetSource, importFile } from '../lib/sourceRender'

type Mode = 'question' | 'scheme'

const coarsePointer = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

export function AddQuestions() {
  const sources = useLiveQuery(() => db.sources.orderBy('createdAt').reverse().toArray(), []) ?? []
  const questions = useLiveQuery(async () => live(await db.questions.toArray()), []) ?? []

  const [paperId, setPaperId] = useState('')
  const [schemeId, setSchemeId] = useState('')
  const [mode, setMode] = useState<Mode>('question')
  const [qRegions, setQRegions] = useState<Region[]>([])
  const [sRegions, setSRegions] = useState<Region[]>([])
  const [drawOn, setDrawOn] = useState(!coarsePointer)

  const [prefix, setPrefix] = useState('')
  const [prefixTyped, setPrefixTyped] = useState(false)
  const [number, setNumber] = useState('1')
  const [marks, setMarks] = useState('')
  const [subjectId, setSubjectId] = useState('')
  const [subcategoryIds, setSubcategoryIds] = useState<string[]>([])
  // Exam / Non official: remembered between saves (and visits), so a run of questions from one source is quick.
  const [official, setOfficialState] = useState(() => localStorage.getItem('qb.addOfficial') === '1')
  const setOfficial = (v: boolean) => {
    localStorage.setItem('qb.addOfficial', v ? '1' : '0')
    setOfficialState(v)
  }

  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string }>()

  const paper = sources.find((s) => s.id === paperId)
  const scheme = sources.find((s) => s.id === schemeId)
  const shownSource = mode === 'question' ? paper : scheme

  /** Switch question paper; the paper name follows it unless the user typed their own. */
  const choosePaper = (id: string, name?: string) => {
    setPaperId(id)
    if (name && !prefixTyped) {
      setPrefix(name)
      setNumber('1')
    }
  }

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    setMsg(undefined)
    const errors: string[] = []
    const added = []
    for (const f of Array.from(files)) {
      try {
        added.push(await importFile(f))
      } catch (e) {
        errors.push((e as Error).message)
      }
    }
    setBusy(false)
    // Guess which file is which: names like "…mark scheme…" or "…_ms" are mark schemes.
    const looksLikeScheme = (n: string) => /mark|scheme|(^|[^a-z])ms([^a-z]|$)/i.test(n)
    const schemes = added.filter((s) => looksLikeScheme(s.name))
    const papers = added.filter((s) => !looksLikeScheme(s.name))
    if (added.length === 1) {
      if (mode === 'question') choosePaper(added[0].id, added[0].name)
      else setSchemeId(added[0].id)
    } else {
      if (papers[0]) choosePaper(papers[0].id, papers[0].name)
      if (schemes[0]) setSchemeId(schemes[0].id)
    }
    if (errors.length) setMsg({ kind: 'error', text: errors.join('\n') })
  }

  // Boxes to draw on the currently shown source.
  const shownRegions: ShownRegion[] = useMemo(() => {
    if (!shownSource) return []
    const out: ShownRegion[] = []
    for (const q of questions) {
      const rs = mode === 'question' ? q.questionRegions : q.schemeRegions
      rs.filter((r) => r.sourceId === shownSource.id).forEach((r) => out.push({ ...r, tag: q.label, kind: 'saved' }))
    }
    const mine = mode === 'question' ? qRegions : sRegions
    const setMine = mode === 'question' ? setQRegions : setSRegions
    mine.forEach((r, i) => {
      if (r.sourceId !== shownSource.id) return
      out.push({
        ...r,
        kind: mode,
        tag: `${mode === 'question' ? 'Question' : 'Mark scheme'} ${mine.length > 1 ? `part ${i + 1}` : ''}`.trim(),
        onRemove: () => setMine((list) => list.filter((_, j) => j !== i)),
      })
    })
    return out
  }, [shownSource, questions, mode, qRegions, sRegions])

  const addRegion = (r: Region) => {
    if (mode === 'question') setQRegions((l) => [...l, r])
    else setSRegions((l) => [...l, r])
  }

  const label = [prefix.trim(), number.trim() && `Q${number.trim()}`].filter(Boolean).join(' ')
  const marksNum = Number(marks)
  const problems = [
    !qRegions.length && 'draw at least one box around the question',
    !sRegions.length && 'draw at least one box around the mark scheme',
    official && !(Number.isInteger(marksNum) && marksNum >= 1 && marksNum <= 200) && 'enter the total marks',
    !subjectId && 'choose a subject',
    !subcategoryIds.length && 'choose at least one subcategory',
  ].filter(Boolean) as string[]

  const save = async () => {
    if (problems.length) return
    setBusy(true)
    setMsg(undefined)
    try {
      const questionImageIds = await cropRegions(qRegions)
      const schemeImageIds = await cropRegions(sRegions)
      const q: Question = stamp({
        subjectId,
        subcategoryIds,
        label: label || 'Untitled question',
        // Non official questions have no marks (only correct / incorrect).
        marks: official ? marksNum : 0,
        questionImageIds,
        schemeImageIds,
        questionRegions: qRegions,
        schemeRegions: sRegions,
        official,
      })
      await db.questions.add(q)
      setQRegions([])
      setSRegions([])
      setMarks('')
      setMode('question')
      const n = Number(number)
      if (Number.isInteger(n)) setNumber(String(n + 1))
      setMsg({ kind: 'ok', text: `Saved “${q.label}” (${official ? `${q.marks} mark${q.marks === 1 ? '' : 's'}` : 'Non official'}).` })
    } catch (e) {
      setMsg({ kind: 'error', text: `Could not save: ${(e as Error).message}` })
    } finally {
      setBusy(false)
    }
  }

  const removeSource = async (id: string) => {
    const s = sources.find((x) => x.id === id)
    if (!s || !confirm(`Remove “${s.name}” from this device? Questions already cropped from it are kept.`)) return
    await deleteSource(s)
    forgetSource(s.id)
    if (paperId === id) setPaperId('')
    if (schemeId === id) setSchemeId('')
    setQRegions((l) => l.filter((r) => r.sourceId !== id))
    setSRegions((l) => l.filter((r) => r.sourceId !== id))
  }

  return (
    <div className="add-layout">
      <section className="add-main">
        <div className="card add-toolbar">
          <div className="steps" role="tablist">
            <button role="tab" aria-selected={mode === 'question'} className={mode === 'question' ? 'step active q' : 'step'} onClick={() => setMode('question')}>
              1. Question <span className="count">{qRegions.length}</span>
            </button>
            <button role="tab" aria-selected={mode === 'scheme'} className={mode === 'scheme' ? 'step active s' : 'step'} onClick={() => setMode('scheme')}>
              2. Mark scheme <span className="count">{sRegions.length}</span>
            </button>
          </div>
          <div className="toolbar-row">
            <label className="grow">
              <span>{mode === 'question' ? 'Question paper' : 'Mark scheme file'}</span>
              <select
                value={mode === 'question' ? paperId : schemeId}
                onChange={(e) =>
                  mode === 'question'
                    ? choosePaper(e.target.value, sources.find((x) => x.id === e.target.value)?.name)
                    : setSchemeId(e.target.value)
                }
              >
                <option value="">{sources.length ? 'Choose a file…' : 'Upload a file first'}</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.kind === 'pdf' ? `${s.pageCount} page${s.pageCount === 1 ? '' : 's'}` : 'image'})
                  </option>
                ))}
              </select>
            </label>
            <label className="btn primary upload-btn">
              {busy ? 'Working…' : 'Upload PDFs / images'}
              <input type="file" multiple accept="application/pdf,image/*" hidden disabled={busy} onChange={(e) => {
                upload(e.target.files)
                e.target.value = ''
              }} />
            </label>
            {shownSource && (
              <button className="ghost" onClick={() => removeSource(shownSource.id)} title="Remove this file from the device">
                Remove file
              </button>
            )}
          </div>
          <div className="toolbar-row hint">
            <button className={drawOn ? 'toggle on' : 'toggle'} onClick={() => setDrawOn((d) => !d)}>
              {drawOn ? '✏️ Drawing boxes' : '✋ Scrolling'}
            </button>
            <span className="muted">
              {mode === 'question'
                ? 'Drag a box around the whole question (all parts). Use several boxes if it runs over pages.'
                : 'Now drag a box around the matching mark scheme answer.'}
            </span>
          </div>
        </div>

        {shownSource ? (
          <SourceViewer
            key={shownSource.id}
            source={shownSource}
            regions={shownRegions}
            drawKind={mode}
            drawEnabled={drawOn}
            onDraw={addRegion}
          />
        ) : (
          <div className="card empty">
            <p>
              {mode === 'question'
                ? 'Upload a past paper or screenshots, then choose the question paper above.'
                : 'Choose the mark scheme file above (upload it if you haven’t yet).'}
            </p>
          </div>
        )}
      </section>

      <aside className="card add-side">
        <h2>Question details</h2>
        <label>
          <span>Paper name</span>
          <input value={prefix} onChange={(e) => { setPrefix(e.target.value); setPrefixTyped(e.target.value !== '') }} placeholder="e.g. June 2023 Paper 1" />
        </label>
        <div className="row">
          <label>
            <span>Question no.</span>
            <input value={number} onChange={(e) => setNumber(e.target.value)} inputMode="numeric" />
          </label>
          {official && (
            <label>
              <span>Total marks</span>
              <input value={marks} onChange={(e) => setMarks(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="e.g. 6" />
            </label>
          )}
        </div>
        {official && marksNum > 0 && <p className="muted small">Time allowed: {formatSecs(marksNum * 45)}</p>}
        <ExamToggle value={official} onChange={setOfficial} />
        {!official && <p className="muted small">Non official questions have no marks or timer: in Practice you just mark them correct or incorrect.</p>}
        <MultiCategoryPicker
          subjectId={subjectId}
          subcategoryIds={subcategoryIds}
          onChange={(s, c) => {
            setSubjectId(s)
            setSubcategoryIds(c)
          }}
        />
        <p className="muted small">Saving as: <strong>{label || 'Untitled question'}</strong> ({official ? 'Exam' : 'Non official'})</p>
        {problems.length > 0 && <p className="muted small">To save: {problems.join(', ')}.</p>}
        <button className="primary block" disabled={busy || problems.length > 0} onClick={save}>
          {busy ? 'Saving…' : 'Save question'}
        </button>
        {(qRegions.length > 0 || sRegions.length > 0) && (
          <button className="ghost block" onClick={() => { setQRegions([]); setSRegions([]); setMode('question') }}>
            Clear boxes
          </button>
        )}
        {msg && <p className={msg.kind === 'ok' ? 'success' : 'error'}>{msg.text}</p>}
      </aside>
    </div>
  )
}

export function formatSecs(total: number) {
  const s = Math.round(Math.abs(total))
  const m = Math.floor(s / 60)
  const r = s % 60
  if (!m) return `${r}s`
  return r ? `${m} min ${r}s` : `${m} min`
}
