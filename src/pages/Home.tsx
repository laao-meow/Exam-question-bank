import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { StreakCalendar } from '../components/StreakCalendar'
import { db, live } from '../db'
import { go } from '../lib/router'
import { formatDuration, percent } from '../lib/format'
import { aggregate, countAttempts, periodStart } from '../lib/stats'

export function Home() {
  const data = useLiveQuery(async () => {
    const questions = await db.questions.toArray()
    return {
      questions: live(questions).length,
      subjects: live(await db.subjects.toArray()).length,
      attempts: countAttempts(live(await db.attempts.toArray()), questions),
    }
  }, [])
  const narrow = useNarrow()

  const weekAttempts = data?.attempts.filter((a) => a.at >= periodStart('7d')) ?? []
  const week = data ? aggregate(weekAttempts).total : undefined
  // The % tile uses Exam questions only, like the Stats page by default.
  const weekExam = aggregate(weekAttempts, false).total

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
          <div className="card tile"><strong>{percent(weekExam.scored, weekExam.attempted)}%</strong><span>marks scored this week (Exam)</span></div>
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
  const query = '(max-width: 700px)'
  const [narrow, setNarrow] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setNarrow(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return narrow
}
