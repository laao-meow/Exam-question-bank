import { useLiveQuery } from 'dexie-react-hooks'
import { db, live } from '../db'
import { go } from '../lib/router'

export function Home() {
  const stats = useLiveQuery(async () => ({
    questions: live(await db.questions.toArray()).length,
    subjects: live(await db.subjects.toArray()).length,
  }), [])
  return (
    <div className="stack">
      <h1>Revision</h1>
      <div className="card">
        <p>{stats ? `${stats.questions} questions across ${stats.subjects} subjects.` : '…'}</p>
        <div className="row-buttons">
          <button className="primary" onClick={() => go('practice')}>Practise</button>
          <button onClick={() => go('add')}>Add questions</button>
          <button onClick={() => go('library')}>Browse library</button>
        </div>
      </div>
      <div className="row-buttons">
        <button className="ghost" onClick={() => go('categories')}>◫ Subjects & subcategories</button>
        <button className="ghost" onClick={() => go('settings')}>⚙ Settings</button>
      </div>
      <p className="muted small">Your streak calendar and stats arrive in the next build step.</p>
    </div>
  )
}
