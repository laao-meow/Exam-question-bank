import type { Attempt, Question, SettingsRow } from '../db'

/** Seconds allowed for a question: 45 s per mark (75% of marks, in minutes). */
export const allowedSeconds = (marks: number) => marks * 45

const DAY = 86_400_000
/** Overtime counts up to this many times the allowed time (stops one bad attempt dominating). */
const MAX_OVERTIME = 2
/** A typical attempt's "need": what an untouched subcategory/question is assumed to have. */
const BASELINE = 0.35
/** The prior counts like this many attempts at BASELINE, so one attempt can't swing things wildly. */
const PRIOR_WEIGHT = 1
/** Subcategories you always ace still come up this fraction as often as an average one. */
const MIN_FACTOR = 0.15
const MAX_FACTOR = 8

export type Weights = Pick<SettingsRow, 'marksWeight' | 'timeWeight' | 'halfLifeDays'>

/** How badly an attempt went: lost-marks fraction and overtime fraction, scaled by the settings. */
export function attemptNeed(a: Pick<Attempt, 'marksAvailable' | 'marksScored' | 'secondsTaken' | 'secondsAllowed'>, w: Weights) {
  const lost = a.marksAvailable > 0 ? 1 - a.marksScored / a.marksAvailable : 0
  const over = a.secondsAllowed > 0 ? Math.min(MAX_OVERTIME, Math.max(0, a.secondsTaken / a.secondsAllowed - 1)) : 0
  return w.marksWeight * lost + w.timeWeight * over
}

/** Older attempts count less: half as much every `halfLifeDays`. */
export const ageWeight = (at: number, now: number, halfLifeDays: number) =>
  Math.pow(0.5, Math.max(0, now - at) / (Math.max(0.5, halfLifeDays) * DAY))

/** Typical need for an average attempt under the current settings, so the scale stays fair when sliders change. */
const baseline = (w: Weights) => BASELINE * Math.max(0.1, w.marksWeight + w.timeWeight * 0.5) / 1.5

/**
 * Relative frequency factor from a set of attempts: 1 = average, above 1 = shown more,
 * below 1 = shown less (consistently perfect and on time).
 */
export function frequencyFactor(attempts: Attempt[], w: Weights, now = Date.now()) {
  const b = baseline(w)
  let sum = b * PRIOR_WEIGHT
  let weight = PRIOR_WEIGHT
  for (const a of attempts) {
    const aw = ageWeight(a.at, now, w.halfLifeDays)
    sum += aw * attemptNeed(a, w)
    weight += aw
  }
  const avg = sum / weight
  return Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, avg / b))
}

/**
 * Spacing: a question you just did shouldn't come straight back. It recovers over ~1 day
 * if you lost marks, ~1 week if you got full marks on time.
 */
export function recencyFactor(lastAttempt: Attempt | undefined, w: Weights, now = Date.now()) {
  if (!lastAttempt) return 1.5 // never tried: a little boost
  const days = (now - lastAttempt.at) / DAY
  const need = attemptNeed(lastAttempt, w)
  const recoverDays = need > 0.001 ? 1 : 7
  return Math.max(0.05, 1 - Math.exp(-days / recoverDays))
}

export interface PoolEntry {
  subcategoryId: string
  /** Chance this subcategory is picked next (0..1). */
  chance: number
  factor: number
  questionCount: number
}

/**
 * Pick the next question.
 * 1) choose a subcategory in proportion to its frequency factor;
 * 2) within it, choose a question in proportion to its own factor × spacing.
 */
export function chooseNext(opts: {
  questions: Question[]
  attempts: Attempt[]
  /** Subcategories in play (all of the subject's if the user picked none). */
  subcategoryIds: string[]
  weights: Weights
  /** Question ids to avoid (e.g. the last few shown this session). */
  avoid: string[]
  now?: number
  random?: () => number
}): Question | undefined {
  const { questions, attempts, weights, avoid } = opts
  const now = opts.now ?? Date.now()
  const rnd = opts.random ?? Math.random
  const pool = subcategoryPool(opts.subcategoryIds, questions, attempts, weights, now)
  if (!pool.length) return undefined

  const byQuestion = groupBy(attempts, (a) => a.questionId)
  const avoidSet = new Set(avoid)

  // Try subcategories in weighted order until one has a question we can show.
  const remaining = [...pool]
  while (remaining.length) {
    const sub = weightedPick(remaining, (p) => p.chance, rnd)!
    remaining.splice(remaining.indexOf(sub), 1)
    const inSub = questions.filter((q) => q.subcategoryIds.includes(sub.subcategoryId))
    const candidates = inSub.filter((q) => !avoidSet.has(q.id))
    const list = candidates.length ? candidates : remaining.length ? [] : inSub
    if (!list.length) continue
    return weightedPick(list, (q) => {
      const hist = (byQuestion.get(q.id) ?? []).sort((a, b) => b.at - a.at)
      return frequencyFactor(hist, weights, now) * recencyFactor(hist[0], weights, now)
    }, rnd)
  }
  return undefined
}

/** Frequency factor and pick chance for each subcategory that has questions. */
export function subcategoryPool(
  subcategoryIds: string[],
  questions: Question[],
  attempts: Attempt[],
  weights: Weights,
  now = Date.now(),
): PoolEntry[] {
  const entries = subcategoryIds
    .map((id) => ({
      subcategoryId: id,
      questionCount: questions.filter((q) => q.subcategoryIds.includes(id)).length,
      factor: frequencyFactor(attempts.filter((a) => a.subcategoryIds.includes(id)), weights, now),
      chance: 0,
    }))
    .filter((e) => e.questionCount > 0)
  const total = entries.reduce((n, e) => n + e.factor, 0)
  for (const e of entries) e.chance = total ? e.factor / total : 0
  return entries
}

function weightedPick<T>(items: T[], weight: (t: T) => number, rnd: () => number): T | undefined {
  const ws = items.map((i) => Math.max(0, weight(i)))
  const total = ws.reduce((a, b) => a + b, 0)
  if (!total) return items[Math.floor(rnd() * items.length)]
  let r = rnd() * total
  for (let i = 0; i < items.length; i++) {
    r -= ws[i]
    if (r <= 0) return items[i]
  }
  return items[items.length - 1]
}

function groupBy<T>(rows: T[], key: (t: T) => string) {
  const m = new Map<string, T[]>()
  for (const r of rows) {
    const k = key(r)
    const l = m.get(k)
    if (l) l.push(r)
    else m.set(k, [r])
  }
  return m
}
