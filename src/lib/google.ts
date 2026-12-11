import { useEffect, useState } from 'react'
import { db, getSettings, type CalEvent } from '../db'
import { addDays, isoDate, parseDate, today } from './dates'
import { reconcileReviewNotes } from './reviews'

/*
 * Google sign-in (Google Identity Services, in the browser) and two-way Google Calendar sync.
 * The user makes their own OAuth client ID in Google Cloud and pastes it into Settings.
 * Access tokens last about an hour; after that a tap on "Sync with Google" gets a new one.
 */

// Calendar (read/write) and Drive limited to files this app makes (mistake copies, folders, the Mistakes docs).
const SCOPES = 'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/drive.file'
const TOKEN_KEY = 'qb.googleToken'
const CONNECTED_KEY = 'qb.googleConnected'
const API = 'https://www.googleapis.com/calendar/v3'

/* ---------------- Status, for the UI ---------------- */

export interface GoogleStatus {
  /** off = not connected on this device; login = needs a tap to sign in again. */
  state: 'off' | 'login' | 'syncing' | 'ok' | 'error'
  lastSynced?: number
  error?: string
}
let status: GoogleStatus = { state: localStorage.getItem(CONNECTED_KEY) ? 'login' : 'off' }
const listeners = new Set<(s: GoogleStatus) => void>()
function setStatus(s: Partial<GoogleStatus>) {
  status = { ...status, ...s }
  listeners.forEach((l) => l(status))
}
export function useGoogleStatus() {
  const [s, set] = useState(status)
  useEffect(() => {
    listeners.add(set)
    return () => void listeners.delete(set)
  }, [])
  return s
}

/* ---------------- Sign-in ---------------- */

interface Token { value: string; exp: number }
const readToken = (): Token | undefined => {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null
    return t && t.exp > Date.now() + 60_000 ? t : undefined
  } catch {
    return undefined
  }
}
export const googleConnected = () => !!localStorage.getItem(CONNECTED_KEY)
export const hasValidToken = () => !!readToken()

interface TokenResponse { access_token?: string; expires_in?: number; error?: string; error_description?: string }
interface Gis {
  accounts: { oauth2: {
    initTokenClient(cfg: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: { type: string; message?: string }) => void }): { requestAccessToken(o?: { prompt?: string }): void }
    revoke(token: string, done?: () => void): void
  } }
}
const gis = () => (window as unknown as { google?: Gis }).google

let loading: Promise<void> | undefined
function loadGis() {
  if (gis()?.accounts) return Promise.resolve()
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      loading = undefined
      reject(new Error('Could not load Google sign-in. Check your internet connection.'))
    }
    document.head.appendChild(s)
  })
  return loading
}

/** Sign in to Google (opens Google's own pop-up). Call from a button tap so the pop-up isn't blocked. */
export async function connectGoogle(): Promise<void> {
  const clientId = (await getSettings()).googleClientId?.trim()
  if (!clientId) throw new Error('Paste your Google client ID first (see the steps above).')
  await loadGis()
  const first = !googleConnected()
  const resp = await new Promise<TokenResponse>((resolve, reject) => {
    gis()!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: resolve,
      error_callback: (e) => reject(new Error(e.type === 'popup_closed' ? 'The Google window was closed before finishing.' : e.message || e.type)),
    }).requestAccessToken({ prompt: first ? 'consent' : '' })
  })
  if (!resp.access_token) throw new Error(resp.error_description || resp.error || 'Google did not allow access.')
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ value: resp.access_token, exp: Date.now() + (resp.expires_in ?? 3600) * 1000 }))
  localStorage.setItem(CONNECTED_KEY, '1')
  setStatus({ state: 'ok', error: undefined })
}

export function disconnectGoogle() {
  const t = readToken()
  if (t) gis()?.accounts.oauth2.revoke(t.value)
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(CONNECTED_KEY)
  setStatus({ state: 'off', error: undefined })
}

export class NeedsLogin extends Error {}

/** Call a Google API with the signed-in token. Paths starting with '/' are Calendar API paths. */
export async function gfetch<T>(path: string, init: RequestInit = {}, okStatuses: number[] = []): Promise<T | undefined> {
  const t = readToken()
  if (!t) throw new NeedsLogin('Sign in to Google again.')
  const res = await fetch(path.startsWith('http') ? path : API + path, {
    ...init,
    headers: { Authorization: `Bearer ${t.value}`, ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
  })
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    throw new NeedsLogin('Sign in to Google again.')
  }
  if (okStatuses.includes(res.status)) return undefined
  if (!res.ok) {
    let msg = `Google said ${res.status}`
    try { msg = (await res.json()).error?.message ?? msg } catch { /* not JSON */ }
    throw Object.assign(new Error(msg), { status: res.status })
  }
  return res.status === 204 ? undefined : (await res.json()) as T
}

/* ---------------- Calendars ---------------- */

export interface GoogleCalendar { id: string; name: string; color?: string; primary: boolean }

/** The user's Google calendars. The main one always has the id 'primary'. */
export async function listCalendars(): Promise<GoogleCalendar[]> {
  const r = await gfetch<{ items: { id: string; summary: string; summaryOverride?: string; primary?: boolean; backgroundColor?: string }[] }>('/users/me/calendarList')
  return (r?.items ?? []).map((c) => ({
    id: c.primary ? 'primary' : c.id, name: c.summaryOverride ?? c.summary, color: c.backgroundColor, primary: !!c.primary,
  })).sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name))
}

const selectedCalendars = async () => (await getSettings()).googleCalendars ?? ['primary']

/* ---------------- Events: app <-> Google ---------------- */

/** Google's event colours (colorId -> name, colour), as shown in Google Calendar. */
export const EVENT_COLORS: Record<string, [string, string]> = {
  1: ['Lavender', '#7986cb'], 2: ['Sage', '#33b679'], 3: ['Grape', '#8e24aa'], 4: ['Flamingo', '#e67c73'],
  5: ['Banana', '#f6bf26'], 6: ['Tangerine', '#f4511e'], 7: ['Peacock', '#039be5'], 8: ['Graphite', '#616161'],
  9: ['Blueberry', '#3f51b5'], 10: ['Basil', '#0b8043'], 11: ['Tomato', '#d50000'],
}

const SR_MARK = '\n\n— Spaced repetition (added by Question Bank) —\n'

interface GEvent {
  id: string
  status?: string
  updated: string
  summary?: string
  description?: string
  colorId?: string
  start?: { date?: string; dateTime?: string }
  end?: { date?: string; dateTime?: string }
  extendedProperties?: { private?: Record<string, string> }
}

/** App event ids are UUIDs; as hex they are valid Google event ids, so creating the same event twice can't duplicate it. */
const googleIdFor = (id: string) => id.replace(/-/g, '').toLowerCase()

function toGoogle(e: CalEvent) {
  const when = (ms: number) => e.allDay ? { date: isoDate(ms), dateTime: null } : { date: null, dateTime: new Date(ms).toISOString() }
  return {
    summary: e.title,
    description: (e.notes || '') + (e.srNote ? SR_MARK + e.srNote : ''),
    colorId: e.color || null,
    start: when(e.start),
    end: when(e.end),
    extendedProperties: { private: { qbId: e.id, qbSubject: e.subjectId ?? '', qbTopics: (e.subcategoryIds ?? []).join(','), qbImportant: e.important ? '1' : '0' } },
  }
}

function fromGoogle(g: GEvent): Pick<CalEvent, 'title' | 'allDay' | 'start' | 'end' | 'notes' | 'color' | 'subjectId' | 'subcategoryIds' | 'srNote' | 'important'> {
  const allDay = !!g.start?.date
  const start = allDay ? parseDate(g.start!.date!) : Date.parse(g.start?.dateTime ?? '')
  const end = allDay ? parseDate(g.end?.date ?? g.start!.date!) : Date.parse(g.end?.dateTime ?? g.start?.dateTime ?? '')
  const desc = g.description ?? ''
  const cut = desc.indexOf(SR_MARK)
  const p = g.extendedProperties?.private ?? {}
  return {
    title: g.summary ?? '(No title)',
    allDay,
    start,
    end: Math.max(end, start),
    notes: cut >= 0 ? desc.slice(0, cut) : desc,
    color: g.colorId ?? '',
    subjectId: p.qbSubject || undefined,
    subcategoryIds: p.qbTopics ? p.qbTopics.split(',') : undefined,
    srNote: cut >= 0 ? desc.slice(cut + SR_MARK.length) : undefined,
    // Events the app never changed have no star setting in Google: keep the app's own.
    ...(p.qbImportant !== undefined ? { important: p.qbImportant === '1' } : {}),
  }
}

const enc = encodeURIComponent

/** Send app changes (new, edited, deleted events) to Google Calendar. */
async function pushEvents() {
  for (const e of await db.events.where('gDirty').equals(1).toArray()) {
    let google = e.google
    if (e.deleted) {
      if (google) await gfetch(`/calendars/${enc(google.calendarId)}/events/${enc(google.eventId)}`, { method: 'DELETE' }, [404, 410])
    } else if (google) {
      let r: GEvent | undefined
      try {
        r = await gfetch<GEvent>(`/calendars/${enc(google.calendarId)}/events/${enc(google.eventId)}`, { method: 'PATCH', body: JSON.stringify(toGoogle(e)) }, [404, 410])
      } catch (err) {
        // A calendar you can only read (e.g. shared by school): keep the change (such as a star) in the app only.
        if ((err as { status?: number }).status !== 403 || /rate ?limit|quota/i.test((err as Error).message)) throw err
        await markSent(e)
        continue
      }
      google = r ? { ...google, updated: r.updated } : undefined
      if (!r) { await db.events.update(e.id, { deleted: 1, gDirty: 0, updatedAt: Date.now() }); continue } // deleted in Google meanwhile
    } else {
      const eventId = googleIdFor(e.id)
      let r: GEvent | undefined
      try {
        r = await gfetch<GEvent>('/calendars/primary/events', { method: 'POST', body: JSON.stringify({ id: eventId, ...toGoogle(e) }) })
      } catch (err) {
        // Already created (e.g. by another device): update it instead.
        if ((err as { status?: number }).status !== 409) throw err
        r = await gfetch<GEvent>(`/calendars/primary/events/${eventId}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed', ...toGoogle(e) }) })
      }
      google = { calendarId: 'primary', eventId, updated: r!.updated }
    }
    await markSent(e, google)
  }
}

/** Done sending, unless it was edited again meanwhile. */
async function markSent(e: CalEvent, google?: CalEvent['google']) {
  const cur = await db.events.get(e.id)
  if (cur && cur.updatedAt === e.updatedAt) await db.events.update(e.id, { gDirty: 0, ...(google ? { google } : {}) })
}

/** Copy Google Calendar events between `from` and `to` into the app (new, changed and deleted ones). */
async function pullEvents(from: number, to: number) {
  for (const cal of await selectedCalendars()) {
    let pageToken = ''
    do {
      const q = `timeMin=${enc(new Date(from).toISOString())}&timeMax=${enc(new Date(to).toISOString())}&singleEvents=true&showDeleted=true&maxResults=2500${pageToken ? `&pageToken=${enc(pageToken)}` : ''}`
      const r = await gfetch<{ items: GEvent[]; nextPageToken?: string }>(`/calendars/${enc(cal)}/events?${q}`, {}, [404])
      if (!r) break // calendar removed or no longer shared
      for (const g of r.items) {
        const id = g.extendedProperties?.private?.qbId ?? `g:${cal}:${g.id}`
        const local = await db.events.get(id)
        if (local?.gDirty) continue // changed in the app; ours is sent first
        if (g.status === 'cancelled') {
          if (local && !local.deleted) await db.events.update(id, { deleted: 1, updatedAt: Date.now() })
          continue
        }
        if (local && !local.deleted && local.google?.updated === g.updated) continue
        const now = Date.now()
        await db.events.put({
          ...local, ...fromGoogle(g), id, createdAt: local?.createdAt ?? now, updatedAt: now, deleted: 0, gDirty: 0,
          google: { calendarId: cal, eventId: g.id, updated: g.updated },
        })
      }
      pageToken = r.nextPageToken ?? ''
    } while (pageToken)
  }
}

let running: Promise<void> | undefined
let again = false
let wanted = { from: 0, to: 0 }

/**
 * Two-way sync with Google Calendar, covering 3 months back to a year ahead (plus any range asked for).
 * Does nothing if Google isn't connected on this device; asks for a tap to sign in when the hour-long token ran out.
 */
export function syncGoogle(range?: { from: number; to: number }): Promise<void> {
  const from = Math.min(addDays(today(), -92), range?.from ?? Infinity)
  const to = Math.max(addDays(today(), 366), range?.to ?? 0)
  wanted = { from: Math.min(wanted.from || from, from), to: Math.max(wanted.to, to) }
  if (!googleConnected()) return Promise.resolve()
  if (!readToken()) {
    setStatus({ state: 'login' })
    return Promise.resolve()
  }
  // Already syncing: go round once more afterwards so changes made meanwhile are sent too.
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    setStatus({ state: 'syncing', error: undefined })
    try {
      do {
        again = false
        const { from, to } = wanted
        await pushEvents()
        await pullEvents(from, to)
        if (await reconcileReviewNotes()) await pushEvents()
      } while (again)
      setStatus({ state: 'ok', lastSynced: Date.now() })
    } catch (e) {
      if (e instanceof NeedsLogin) setStatus({ state: 'login' })
      else setStatus({ state: 'error', error: (e as Error).message })
    } finally {
      running = undefined
      again = false
      wanted = { from: 0, to: 0 }
    }
  })()
  return running
}

let timer: ReturnType<typeof setTimeout> | undefined
/** Sync with Google soon (after an edit in the app). */
export function scheduleGoogleSync() {
  clearTimeout(timer)
  timer = setTimeout(() => void syncGoogle(), 1500)
}
