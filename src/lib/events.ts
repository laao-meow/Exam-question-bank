import { db, type CalEvent, type Subject } from '../db'
import { addDays } from './dates'
import { EVENT_COLORS, scheduleGoogleSync } from './google'

/** Star or unstar an event (from the day view). */
export async function toggleImportant(e: CalEvent) {
  await db.events.update(e.id, { important: !e.important, gDirty: 1, updatedAt: Date.now() })
  scheduleGoogleSync()
}

/** The colour an event is drawn in: its own colour, else its subject's, else the app's blue. */
export function eventColor(e: CalEvent, subjects: Map<string, Subject>) {
  return EVENT_COLORS[e.color]?.[1] ?? (e.subjectId && subjects.get(e.subjectId)?.color) ?? '#2563eb'
}

/** Whether an event covers any part of the day starting at `day`. */
export const covers = (e: CalEvent, day: number) => e.start < addDays(day, 1) && e.end > day
