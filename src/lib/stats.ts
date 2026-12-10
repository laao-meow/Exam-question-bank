import { isExam, type Attempt, type Question } from '../db'

const DAY = 86_400_000

/** An attempt with its Exam / Non official type settled. */
export type CountedAttempt = Attempt & { official: boolean }

/**
 * Non official questions are only marked correct or incorrect and have no timer. Each one counts as
 * 1 mark (correct = 1/1, incorrect = 0/1) with no time allowed. The question's current type wins, so
 * older attempts (made with marks and a timer) are counted the same way: full marks = correct.
 */
export function countAttempts(attempts: Attempt[], questions: Pick<Question, 'id' | 'official' | 'sourceKey'>[]): CountedAttempt[] {
  const byId = new Map(questions.map((q) => [q.id, q]))
  return attempts.map((a) => {
    const q = byId.get(a.questionId)
    const official = q ? isExam(q) : a.official ?? true
    if (official) return { ...a, official }
    const correct = a.marksAvailable > 0 && a.marksScored >= a.marksAvailable
    return { ...a, official, marksAvailable: 1, marksScored: correct ? 1 : 0, secondsAllowed: 0 }
  })
}

/** Local calendar day, e.g. "2026-12-10". Days end at local midnight. */
export function dayKey(t: number | Date) {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function startOfDay(t: number | Date) {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d
}

export function addDays(d: Date, n: number) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

export interface DayTotal {
  marks: number
  questions: number
  scored: number
  seconds: number
}

export function dailyTotals(attempts: Attempt[]) {
  const m = new Map<string, DayTotal>()
  for (const a of attempts) {
    const k = dayKey(a.at)
    const t = m.get(k) ?? { marks: 0, questions: 0, scored: 0, seconds: 0 }
    t.marks += a.marksAvailable
    t.scored += a.marksScored
    t.questions += 1
    t.seconds += a.secondsTaken
    m.set(k, t)
  }
  return m
}

/**
 * All-time average marks attempted per day, counting missed days as zero.
 * Runs from your first day to yesterday; today joins once you've done something today.
 */
export function dailyAverage(days: Map<string, DayTotal>, now = Date.now()) {
  if (!days.size) return 0
  const first = [...days.keys()].sort()[0]
  const today = startOfDay(now)
  const todayDone = days.has(dayKey(today))
  let count = 0
  let total = 0
  for (let d = new Date(first + 'T00:00:00'); d < today || (todayDone && dayKey(d) === dayKey(today)); d = addDays(d, 1)) {
    count++
    total += days.get(dayKey(d))?.marks ?? 0
  }
  return count ? total / count : 0
}

/** Current streak (alive until midnight if today isn't done yet) and longest ever. */
export function streaks(days: Map<string, DayTotal>, now = Date.now()) {
  const has = (d: Date) => (days.get(dayKey(d))?.questions ?? 0) > 0
  const today = startOfDay(now)
  let current = 0
  let d = has(today) ? today : addDays(today, -1)
  while (has(d)) {
    current++
    d = addDays(d, -1)
  }
  let longest = 0
  let run = 0
  let prev: Date | undefined
  for (const k of [...days.keys()].sort()) {
    const day = new Date(k + 'T00:00:00')
    run = prev && dayKey(addDays(prev, 1)) === k ? run + 1 : 1
    longest = Math.max(longest, run)
    prev = day
  }
  return { current, longest, doneToday: has(today) }
}

/** The calendar colour scale: white (missed) → black → reds → oranges → yellow → greens → blues. */
export const HEAT_STEPS: { upTo: number; color: string; label: string }[] = [
  { upTo: 0.15, color: '#111111', label: 'under 15%' },
  { upTo: 0.3, color: '#7f1d1d', label: '15–30%' },
  { upTo: 0.45, color: '#dc2626', label: '30–45%' },
  { upTo: 0.6, color: '#c2410c', label: '45–60%' },
  { upTo: 0.75, color: '#fb923c', label: '60–75%' },
  { upTo: 0.9, color: '#facc15', label: '75–90%' },
  { upTo: 1.15, color: '#86efac', label: '90–115%' },
  { upTo: 1.5, color: '#22c55e', label: '115–150%' },
  { upTo: 2, color: '#15803d', label: '150–200%' },
  { upTo: 2.75, color: '#60a5fa', label: '200–275%' },
  { upTo: Infinity, color: '#1d4ed8', label: '275%+' },
]
export const MISSED_COLOR = '#ffffff'

export function heatColor(marks: number, average: number) {
  if (marks <= 0) return MISSED_COLOR
  if (average <= 0) return HEAT_STEPS[6].color
  const r = marks / average
  return HEAT_STEPS.find((s) => r < s.upTo)!.color
}

/* ---------------- Stats page aggregation ---------------- */

export type Period = '7d' | '30d' | 'all'
export const periodStart = (p: Period, now = Date.now()) =>
  p === '7d' ? now - 7 * DAY : p === '30d' ? now - 30 * DAY : 0

export interface Agg {
  /** Exam questions only, for time per mark (the 45 s target only applies to them). */
  examAttempted: number
  examSeconds: number
  attempted: number
  scored: number
  seconds: number
  questions: number
  /** Marks shared evenly across a question's subcategories, so shares add up to the subject. */
  attemptedShare: number
  lostShare: number
}

const empty = (): Agg => ({ examAttempted: 0, examSeconds: 0, attempted: 0, scored: 0, seconds: 0, questions: 0, attemptedShare: 0, lostShare: 0 })

/**
 * Totals per subject and subcategory. Time always includes every question; with `includeNon` off,
 * non official questions add only their time (not marks or question counts).
 */
export function aggregate(attempts: CountedAttempt[], includeNon = true) {
  const total = empty()
  const bySubject = new Map<string, Agg>()
  const bySub = new Map<string, Agg>()
  const add = (a: Agg, x: CountedAttempt, share: number) => {
    if (x.official) {
      a.examAttempted += x.marksAvailable
      a.examSeconds += x.secondsTaken
    }
    a.seconds += x.secondsTaken
    if (!x.official && !includeNon) return
    a.attempted += x.marksAvailable
    a.scored += x.marksScored
    a.questions += 1
    a.attemptedShare += x.marksAvailable * share
    a.lostShare += (x.marksAvailable - x.marksScored) * share
  }
  for (const x of attempts) {
    add(total, x, 1)
    const s = bySubject.get(x.subjectId) ?? empty()
    add(s, x, 1)
    bySubject.set(x.subjectId, s)
    const n = x.subcategoryIds.length || 1
    for (const c of x.subcategoryIds) {
      const a = bySub.get(c) ?? empty()
      add(a, x, 1 / n)
      bySub.set(c, a)
    }
  }
  return { total, bySubject, bySub }
}

export function formatDuration(secs: number) {
  const s = Math.round(secs)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h) return `${h}h ${m}m`
  if (m) return `${m}m ${s % 60}s`
  return `${s}s`
}
