import { supabase } from './supabase'
import type { Mode } from '../types'

// The server (api/assist.ts) owns the prompt for each task.
export type AssistTask = 'assist' | 'summary' | 'transcribe' | 'screen' | 'learn'

export interface AssistPayload {
  task: AssistTask
  mode: Mode
  notes?: { kind: string; content: string }[]
  style?: 'short' | 'detailed'
  image?: string // base64 jpeg
  audio?: string // base64 audio
  mime?: string
}

// Timings, in milliseconds. (A setting, so tests do not have to wait.)
export const retry = {
  ms: 1500, // wait before trying again after a failure
  pingAfter: 12000, // no answer yet after this long: check whether the server can be reached at all
  pingTimeout: 6000, // the check itself must answer within this
  hardLimit: 75000 // give up on a single request after this long, whatever happens
}

// Sends a request to /api/assist with the sign-in token.
// Answers can take a while, so a slow request is not cut short. But if nothing has come back after a few seconds, the app
// asks the server a tiny question. If even that gets no answer, the connection to the server is down and the request is
// stopped and tried again, instead of spinning for minutes. Still no luck: you are told plainly what is wrong.
export async function assistFetch(body: unknown, cancel?: AbortSignal): Promise<Response> {
  const { data: s } = await supabase.auth.getSession()
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token ?? ''}` }
  const payload = JSON.stringify(body)
  const pause = () => new Promise(done => setTimeout(done, retry.ms))

  const attempt = async (): Promise<Response> => {
    const stop = new AbortController()
    const check = setTimeout(async () => {
      try { await fetch('/api/assist', { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(retry.pingTimeout) }) } // any reply at all means it is reachable
      catch { stop.abort() }
    }, retry.pingAfter)
    const limit = setTimeout(() => stop.abort(), retry.hardLimit)
    const onCancel = () => stop.abort()
    cancel?.addEventListener('abort', onCancel)
    if (cancel?.aborted) stop.abort()
    try { return await fetch('/api/assist', { method: 'POST', headers, body: payload, signal: stop.signal }) }
    finally { clearTimeout(check); clearTimeout(limit); cancel?.removeEventListener('abort', onCancel) }
  }

  try {
    const r = await attempt()
    if (r.status === 502 || r.status === 503 || r.status === 504) { await pause(); return await attempt() } // the server was briefly unavailable
    return r
  } catch (e) {
    if (cancel?.aborted) throw e // the person pressed Stop: do not try again
    await pause()
    try { return await attempt() } catch { throw new Error('JC AI could not reach its server. Check your internet connection and try again.') }
  }
}

// Authenticated client for /api/assist.
export async function callAssist(payload: AssistPayload, fallback = 'AI request failed'): Promise<string> {
  const r = await assistFetch(payload)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || fallback)
  return String(j.text ?? '')
}
