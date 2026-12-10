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

// How long to wait before trying again after the connection failed. (A setting, so tests do not have to wait.)
export const retry = { ms: 1500 }

// Sends a request to /api/assist with the sign-in token.
// A phone can lose its connection for a moment, so a request that never got an answer is tried once more.
// If it still fails, the message says what happened in plain words instead of "Failed to fetch".
export async function assistFetch(body: unknown): Promise<Response> {
  const { data: s } = await supabase.auth.getSession()
  const send = () => fetch('/api/assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token ?? ''}` },
    body: JSON.stringify(body)
  })
  const pause = () => new Promise(done => setTimeout(done, retry.ms))
  try {
    const r = await send()
    if (r.status === 502 || r.status === 503 || r.status === 504) { await pause(); return await send() } // the server was briefly unavailable
    return r
  } catch {
    await pause()
    try { return await send() } catch { throw new Error('NOVA could not reach its server. Check your internet connection and try again.') }
  }
}

// Authenticated client for /api/assist.
export async function callAssist(payload: AssistPayload, fallback = 'AI request failed'): Promise<string> {
  const r = await assistFetch(payload)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || fallback)
  return String(j.text ?? '')
}
