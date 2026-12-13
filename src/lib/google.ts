import { useEffect, useState } from 'react'
import { TEST_SITE } from './testSite'
import { getSettings } from '../db'
import { supabase } from './cloud'

/*
 * Google sign-in (Google Identity Services, in the browser), used to copy mistakes to Google Drive.
 * The user makes their own OAuth client ID in Google Cloud and pastes it into Settings.
 * Access tokens last about an hour. With the optional Supabase helper (Edge Function "google-token",
 * see supabase/functions) a long-lasting pass is kept server-side and fresh tokens come automatically,
 * on every device signed in to sync; without it, a tap on "Sign in again" gets a new token.
 */

// Drive, limited to files this app makes (mistake copies, folders, the Mistakes docs).
const SCOPES = 'https://www.googleapis.com/auth/drive.file'
const TOKEN_KEY = 'qb.googleToken'
const CONNECTED_KEY = 'qb.googleConnected'
/** '1' = connected through the Supabase helper (stays connected, all devices). */
const HELPER_KEY = 'qb.googleHelper'

/* ---------------- Status, for the UI ---------------- */

export interface GoogleStatus {
  /** off = not connected on this device; login = needs a tap to sign in again. */
  state: 'off' | 'login' | 'ok' | 'error'
  error?: string
}
let status: GoogleStatus = { state: localStorage.getItem(HELPER_KEY) ? 'ok' : localStorage.getItem(CONNECTED_KEY) ? 'login' : 'off' }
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

/* ---------------- Tokens ---------------- */

interface Token { value: string; exp: number }
const readToken = (): Token | undefined => {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null
    return t && t.exp > Date.now() + 60_000 ? t : undefined
  } catch {
    return undefined
  }
}
function saveToken(accessToken: string, expiresIn = 3600): Token {
  const t = { value: accessToken, exp: Date.now() + expiresIn * 1000 }
  localStorage.setItem(TOKEN_KEY, JSON.stringify(t))
  return t
}
function forgetConnection() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(CONNECTED_KEY)
  localStorage.removeItem(HELPER_KEY)
}
export const googleConnected = () => !!localStorage.getItem(CONNECTED_KEY)
/** Connected through the Supabase helper: tokens renew by themselves. */
export const stayConnected = () => !!localStorage.getItem(HELPER_KEY)
/** A Google call can go ahead without a tap (a token now, or the helper can get one). */
export const canUseGoogle = () => !TEST_SITE && googleConnected() && (!!readToken() || stayConnected())

/* ---------------- The Supabase helper ---------------- */

class HelperError extends Error {
  readonly code: string
  constructor(message: string, code: string) {
    super(message)
    this.code = code
  }
}

/** Call the "google-token" Edge Function as the signed-in sync user. */
async function helper<T>(action: string, extra: Record<string, string> = {}): Promise<T> {
  const sb = supabase()
  if (!sb) throw new HelperError('Sync isn’t set up.', 'unavailable')
  const { data: { session } } = await sb.auth.getSession()
  if (!session) throw new HelperError('Sign in to sync first.', 'signed_out')
  const { data, error } = await sb.functions.invoke('google-token', { body: { action, ...extra } })
  if (!error) return data as T
  const res = (error as { context?: unknown }).context
  if (res instanceof Response) {
    if (res.status === 404) throw new HelperError('The Google helper isn’t set up in Supabase.', 'unavailable')
    const j = (await res.json().catch(() => undefined)) as { error?: string; message?: string } | undefined
    throw new HelperError(j?.message ?? `The Google helper said ${res.status}.`, j?.error ?? 'server')
  }
  // No answer at all: offline, or no such function (Supabase's "not found" page can't be read from the browser).
  throw new HelperError(navigator.onLine ? 'The Google helper isn’t set up in Supabase.' : 'You’re offline.', navigator.onLine ? 'unavailable' : 'offline')
}

let helperChecked: Promise<boolean> | undefined
/**
 * Whether the helper is set up and can be used (signed in to sync). Problems with its setup are thrown so
 * Settings can show them; "not set up" or "signed out" just means the hour-at-a-time way is used.
 */
function helperUsable(): Promise<boolean> {
  helperChecked ??= helper<{ connected: boolean }>('status').then(
    (r) => {
      if (r.connected && !googleConnected()) adopt()
      return true
    },
    (e) => {
      helperChecked = undefined
      if (e instanceof HelperError && ['unavailable', 'signed_out', 'offline'].includes(e.code)) return false
      throw e
    },
  )
  return helperChecked
}

/** Connected on another device: use it here too. */
function adopt() {
  localStorage.setItem(CONNECTED_KEY, '1')
  localStorage.setItem(HELPER_KEY, '1')
  setStatus({ state: 'ok', error: undefined })
}

/** On load (and now and then): pick up a connection made on another device. */
export async function checkGoogleHelper() {
  if (googleConnected()) return
  helperChecked = undefined
  try {
    await helperUsable()
  } catch {
    /* setup problems are shown in Settings */
  }
}

/** Load Google sign-in and find out about the helper before "Connect Google" is tapped (so its pop-up isn't blocked). */
export function prepareGoogle() {
  void loadGis().catch(() => undefined)
  return helperUsable().catch((e: Error) => e.message)
}

let renewing: Promise<Token | undefined> | undefined
/** A token for the next Google call: the current one, or a fresh one from the helper. */
async function ensureToken(): Promise<Token | undefined> {
  const t = readToken()
  if (t || !stayConnected()) return t
  renewing ??= (async () => {
    try {
      const r = await helper<{ access_token: string; expires_in: number }>('token')
      return saveToken(r.access_token, r.expires_in)
    } catch (e) {
      if (e instanceof HelperError && e.code === 'reconnect') {
        // Disconnected on another device, or access removed in Google.
        forgetConnection()
        setStatus({ state: 'off', error: undefined })
        return undefined
      }
      if (e instanceof HelperError && e.code === 'signed_out') return undefined
      throw e
    } finally {
      renewing = undefined
    }
  })()
  return renewing
}

/* ---------------- Sign-in ---------------- */

interface TokenResponse { access_token?: string; expires_in?: number; error?: string; error_description?: string }
interface CodeResponse { code?: string; error?: string; error_description?: string }
type GisError = { type: string; message?: string }
interface Gis {
  accounts: { oauth2: {
    initTokenClient(cfg: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: GisError) => void }): { requestAccessToken(o?: { prompt?: string }): void }
    initCodeClient(cfg: { client_id: string; scope: string; ux_mode: 'popup'; select_account?: boolean; callback: (r: CodeResponse) => void; error_callback?: (e: GisError) => void }): { requestCode(): void }
    revoke(token: string, done?: () => void): void
  } }
}
const gis = () => (window as unknown as { google?: Gis }).google
const gisError = (e: GisError) => new Error(e.type === 'popup_closed' ? 'The Google window was closed before finishing.' : e.message || e.type)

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
  if (TEST_SITE) throw new Error('Google is turned off on the test site.')
  const clientId = (await getSettings()).googleClientId?.trim()
  if (!clientId) throw new Error('Paste your Google client ID first (see the steps above).')
  await loadGis()
  if (await helperUsable()) {
    // Stay connected: Google gives a one-time code, the helper swaps it for a long-lasting pass.
    const code = await new Promise<string>((resolve, reject) => {
      gis()!.accounts.oauth2.initCodeClient({
        client_id: clientId,
        scope: SCOPES,
        ux_mode: 'popup',
        select_account: true,
        callback: (r) => (r.code ? resolve(r.code) : reject(new Error(r.error_description || r.error || 'Google did not allow access.'))),
        error_callback: (e) => reject(gisError(e)),
      }).requestCode()
    })
    const r = await helper<{ access_token: string; expires_in: number }>('exchange', { code, clientId })
    saveToken(r.access_token, r.expires_in)
    adopt()
    return
  }
  const first = !googleConnected()
  const resp = await new Promise<TokenResponse>((resolve, reject) => {
    gis()!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: resolve,
      error_callback: (e) => reject(gisError(e)),
    }).requestAccessToken({ prompt: first ? 'consent' : '' })
  })
  if (!resp.access_token) throw new Error(resp.error_description || resp.error || 'Google did not allow access.')
  saveToken(resp.access_token, resp.expires_in)
  localStorage.setItem(CONNECTED_KEY, '1')
  setStatus({ state: 'ok', error: undefined })
}

/** Disconnect Google: on every device when connected through the helper, else on this device. */
export async function disconnectGoogle() {
  if (stayConnected()) await helper('disconnect')
  else {
    const t = readToken()
    if (t) gis()?.accounts.oauth2.revoke(t.value)
  }
  forgetConnection()
  setStatus({ state: 'off', error: undefined })
}

export class NeedsLogin extends Error {}

/** Call a Google API (full URL) with the signed-in token. */
export async function gfetch<T>(url: string, init: RequestInit = {}, okStatuses: number[] = [], retried = false): Promise<T | undefined> {
  const t = await ensureToken()
  if (!t) throw new NeedsLogin('Sign in to Google again.')
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${t.value}`, ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
  })
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    // With the helper, get a fresh token and try once more.
    if (stayConnected() && !retried) return gfetch<T>(url, init, okStatuses, true)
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
