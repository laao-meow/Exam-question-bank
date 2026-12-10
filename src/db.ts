import Dexie, { type EntityTable } from 'dexie'

/** Fields every synced record carries. `deleted` is a soft-delete flag so deletions can sync. */
export interface Base {
  id: string
  createdAt: number
  updatedAt: number
  deleted?: 0 | 1
}

export interface Subject extends Base {
  name: string
  color: string
}

export interface Subcategory extends Base {
  subjectId: string
  name: string
}

/** A rectangle on a page of a source document, in 0..1 page coordinates. */
export interface Region {
  sourceId: string
  page: number
  x: number
  y: number
  w: number
  h: number
}

export interface Question extends Base {
  subjectId: string
  subcategoryId: string
  label: string
  marks: number
  /** Cropped images (ids in `blobs`), shown top to bottom. */
  questionImageIds: string[]
  schemeImageIds: string[]
  /** Where the crops came from, so already-cropped areas can be shown on the source. */
  questionRegions: Region[]
  schemeRegions: Region[]
}

export interface Attempt extends Base {
  questionId: string
  subjectId: string
  subcategoryId: string
  marksAvailable: number
  marksScored: number
  /** Seconds the timer actually ran (pauses excluded). */
  secondsTaken: number
  secondsAllowed: number
  /** When the attempt finished (ms since epoch). */
  at: number
}

/** An uploaded PDF or image that questions are cropped from. Kept on this device only. */
export interface SourceDoc {
  id: string
  name: string
  kind: 'pdf' | 'image'
  blobId: string
  pageCount: number
  createdAt: number
}

export interface StoredBlob {
  id: string
  blob: Blob
  width?: number
  height?: number
}

export const db = new Dexie('question-bank') as Dexie & {
  subjects: EntityTable<Subject, 'id'>
  subcategories: EntityTable<Subcategory, 'id'>
  questions: EntityTable<Question, 'id'>
  attempts: EntityTable<Attempt, 'id'>
  sources: EntityTable<SourceDoc, 'id'>
  blobs: EntityTable<StoredBlob, 'id'>
}

db.version(1).stores({
  subjects: 'id, updatedAt',
  subcategories: 'id, subjectId, updatedAt',
  questions: 'id, subjectId, subcategoryId, updatedAt',
  attempts: 'id, questionId, subjectId, subcategoryId, at, updatedAt',
  sources: 'id, createdAt',
  blobs: 'id',
})

export const uid = () => crypto.randomUUID()

export function stamp<T extends object>(data: T): T & Base {
  const now = Date.now()
  return { id: uid(), createdAt: now, updatedAt: now, ...data }
}

export const live = <T extends { deleted?: 0 | 1 }>(rows: T[]) => rows.filter((r) => !r.deleted)

export const SUBJECT_COLORS = [
  '#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c',
  '#0891b2', '#ca8a04', '#db2777', '#4f46e5', '#65a30d',
]

/* ---------- Subjects & subcategories ---------- */

export async function addSubject(name: string) {
  const count = (await db.subjects.toArray()).length
  const s = stamp({ name: name.trim(), color: SUBJECT_COLORS[count % SUBJECT_COLORS.length] })
  await db.subjects.add(s)
  return s
}

export async function addSubcategory(subjectId: string, name: string) {
  const s = stamp({ subjectId, name: name.trim() })
  await db.subcategories.add(s)
  return s
}

export async function updateRecord(
  table: 'subjects' | 'subcategories' | 'questions',
  id: string,
  changes: Record<string, unknown>,
) {
  await db.table(table).update(id, { ...changes, updatedAt: Date.now() })
}

export async function countQuestions(where: { subjectId?: string; subcategoryId?: string }) {
  const [key, value] = where.subcategoryId
    ? ['subcategoryId', where.subcategoryId]
    : ['subjectId', where.subjectId!]
  const rows = await db.questions.where(key).equals(value).toArray()
  return live(rows).length
}

/* ---------- Questions ---------- */

export async function saveBlob(blob: Blob, width?: number, height?: number) {
  const id = uid()
  await db.blobs.add({ id, blob, width, height })
  return id
}

export async function deleteQuestion(id: string) {
  await updateRecord('questions', id, { deleted: 1 })
}

/* ---------- Sources ---------- */

export async function deleteSource(src: SourceDoc) {
  await db.transaction('rw', db.sources, db.blobs, async () => {
    await db.sources.delete(src.id)
    await db.blobs.delete(src.blobId)
  })
}

/** Ask the browser not to evict our data when storage is low. */
export function requestPersistentStorage() {
  navigator.storage?.persist?.().catch(() => {})
}
