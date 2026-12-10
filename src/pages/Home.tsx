import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { StreakCalendar } from '../components/StreakCalendar'
import { db, live } from '../db'
import { go } from '../lib/router'
import { aggregate, formatDuration, periodStart } from '../lib/stats'

export function Home() {
  const data = useLiveQuery(async () => ({
    questions: live(await db.questions.toArray()).length,
    subjects: live(await db.subjects.toArray()).length,
    attempts: live(await db.attempts.toArray()),
  }), [])
  const narrow = useNarrow()

  const week = data ? aggregate(data.attempts.filter((a) => a.at >= periodStart('7d'))).total : undefined

  return (
    <div className="stack">
      <div className="row-buttons">
        <h1>Revision</h1>
        <span className="spacer" />
        <button className="primary big" onClick={() => go('practice')}>▶ Practise</button>
      </div>
      {data && <StreakCalendar attempts={data.attempts} weeks={narrow ? 26 : 53} />}
      {week && (
        <div className="tiles">
          <div className="card tile"><strong>{week.questions}</strong><span>questions this week</span></div>
          <div className="card tile"><strong>{week.attempted ? Math.round((week.scored / week.attempted) * 100) : 0}%</strong><span>marks scored this week</span></div>
          <div className="card tile"><strong>{formatDuration(week.seconds)}</strong><span>time this week</span></div>
          <div className="card tile"><strong>{data?.questions}</strong><span>questions in your bank ({data?.subjects} subjects)</span></div>
        </div>
      )}
      <div className="row-buttons">
        <button onClick={() => go('stats')}>% Full stats</button>
        <button onClick={() => go('add')}>＋ Add questions</button>
        <button className="ghost" onClick={() => go('categories')}>◫ Subjects & subcategories</button>
        <button className="ghost" onClick={() => go('settings')}>⚙ Settings</button>
      </div>
    </div>
  )
}

function useNarrow() {
  const q = '(max-width: 700px)'
  const [n, setN] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    const on = () => setN(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return n
}
