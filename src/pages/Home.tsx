import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { StreakCalendar } from '../components/StreakCalendar'
import { db, live } from '../db'
import { go } from '../lib/router'
import { formatDuration, percent } from '../lib/format'
import { aggregate, countAttempts, periodStart, type CountedAttempt } from '../lib/stats'

/** The last Home figures, so coming back to Home shows them straight away while they're re-checked. */
let lastAttempts: CountedAttempt[] | undefined
let lastBank: { questions: number; subjects: number } | undefined

export function Home() {
  // Only the attempted questions are read (to know Exam / Non official), not the whole bank, so the heat map is quick.
  const attempts = useLiveQuery(async () => {
    const list = live(await db.attempts.toArray())
    const ids = [...new Set(list.map((a) => a.questionId))]
    const questions = (await db.questions.bulkGet(ids)).filter((q) => !!q)
    lastAttempts = countAttempts(list, questions)
    return lastAttempts
  }, [], lastAttempts)
  // Counting the bank reads every question: done separately so it never holds up the heat map.
  const bank = useLiveQuery(async () => {
    if (!lastBank) await new Promise((r) => setTimeout(r, 300)) // let the heat map draw first
    lastBank = {
      questions: live(await db.questions.toArray()).length,
      subjects: live(await db.subjects.toArray()).length,
    }
    return lastBank
  }, [], lastBank)
  const narrow = useNarrow()

  const weekAttempts = attempts?.filter((a) => a.at >= periodStart('7d')) ?? []
  const week = attempts ? aggregate(weekAttempts).total : undefined
  // The % tile uses Exam questions only, like the Stats page by default.
  const weekExam = aggregate(weekAttempts, false).total

  return (
    <div className="stack">
      <div className="row-buttons">
        <h1>Revision</h1>
        <span className="spacer" />
        <button className="primary big" onClick={() => go('practice')}>▶ Practise</button>
      </div>
      {attempts
        ? <StreakCalendar attempts={attempts} weeks={narrow ? 26 : 53} />
        : <div className="card streak streak-loading muted small">Loading your streak…</div>}
      {week && (
        <div className="tiles">
          <div className="card tile"><strong>{week.questions}</strong><span>questions this week</span></div>
          <div className="card tile"><strong>{percent(weekExam.scored, weekExam.attempted)}%</strong><span>marks scored this week (Exam)</span></div>
          <div className="card tile"><strong>{formatDuration(week.seconds)}</strong><span>time this week</span></div>
          <div className="card tile"><strong>{bank?.questions ?? '…'}</strong><span>questions in your bank ({bank?.subjects ?? '…'} subjects)</span></div>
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
