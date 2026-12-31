import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } }))
import { callAssist, retry } from './assist'

const ok = (text: string) => ({ ok: true, status: 200, json: async () => ({ text }) })
const status = (code: number, error = 'oops') => ({ ok: false, status: code, json: async () => ({ error }) })
const payload = { task: 'assist' as const, mode: 'Meeting' as const, notes: [{ kind: 'note', content: 'hello' }] }

describe('asking the server', () => {
  beforeEach(() => { retry.ms = 0; retry.pingAfter = 40; retry.pingTimeout = 30; retry.hardLimit = 2000 })
  afterEach(() => vi.unstubAllGlobals())

  it('sends the question with the sign-in token and returns the answer', async () => {
    const calls: any[] = []
    vi.stubGlobal('fetch', async (url: string, init: any) => { calls.push({ url, init }); return ok('Hi there') })
    expect(await callAssist(payload)).toBe('Hi there')
    expect(calls[0].url).toBe('/api/assist')
    expect(calls[0].init.headers.Authorization).toBe('Bearer tok')
    expect(JSON.parse(calls[0].init.body).notes[0].content).toBe('hello')
  })
  it('tries again once when the connection drops for a moment', async () => {
    let n = 0
    vi.stubGlobal('fetch', async () => { n++; if (n === 1) throw new TypeError('Failed to fetch'); return ok('Worked the second time') })
    expect(await callAssist(payload)).toBe('Worked the second time')
    expect(n).toBe(2)
  })
  it('explains a lasting connection problem in plain words', async () => {
    let n = 0
    vi.stubGlobal('fetch', async () => { n++; throw new TypeError('Failed to fetch') })
    await expect(callAssist(payload)).rejects.toThrow('JC AI could not reach its server. Check your internet connection and try again.')
    expect(n).toBe(2) // once, and one more try
  })
  it('tries again once when the server is briefly unavailable', async () => {
    let n = 0
    vi.stubGlobal('fetch', async () => (++n === 1 ? status(503) : ok('Back again')))
    expect(await callAssist(payload)).toBe('Back again')
  })
  it('does not retry a real answer such as "limit used up", so no allowance is wasted', async () => {
    let n = 0
    vi.stubGlobal('fetch', async () => { n++; return status(429, 'The free AI limit is used up for now.') })
    await expect(callAssist(payload)).rejects.toThrow('The free AI limit is used up for now.')
    expect(n).toBe(1)
  })
  it('uses the fallback message when the server sends none', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 500, json: async () => { throw new Error('not json') } }))
    await expect(callAssist(payload, 'AI request failed')).rejects.toThrow('AI request failed')
  })

  // A connection that is dead does not fail, it just never answers. These tests stand in for that.
  const hang = (init: any) => new Promise<never>((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))

  it('notices a dead connection, stops waiting, tries again, and says so in plain words', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', (url: string, init: any) => { seen.push(init.method); return hang(init) }) // nothing ever comes back, not even the check
    await expect(callAssist(payload)).rejects.toThrow('JC AI could not reach its server. Check your internet connection and try again.')
    expect(seen.filter(m => m === 'POST').length).toBe(2) // asked, gave up, asked once more
    expect(seen.filter(m => m === 'GET').length).toBe(2) // and checked the server each time
  })
  it('a dead connection that comes back on the second try gives the answer', async () => {
    let posts = 0
    vi.stubGlobal('fetch', (_url: string, init: any) => {
      if (init.method === 'GET') return hang(init)
      return ++posts === 1 ? hang(init) : Promise.resolve(ok('Got through'))
    })
    expect(await callAssist(payload)).toBe('Got through')
    expect(posts).toBe(2)
  })
  it('a slow answer is not cut short when the server can be reached', async () => {
    let posts = 0
    vi.stubGlobal('fetch', (_url: string, init: any) => {
      if (init.method === 'GET') return Promise.resolve(status(405, 'POST only')) // reachable: any reply counts
      posts++
      return new Promise(resolve => setTimeout(() => resolve(ok('Slow but fine')), 150)) // slower than the check
    })
    expect(await callAssist(payload)).toBe('Slow but fine')
    expect(posts).toBe(1) // never asked twice, so no allowance is spent twice
  })
})
