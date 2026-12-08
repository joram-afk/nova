import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler from '../../api/assist'

// The whole server function, with the internet replaced by a script: who is asked, what is sent, what comes back.
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) })
const geminiReply = (text: string) => json({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] })
const run = async (body: object) => {
  const out: { status: number; body: any } = { status: 0, body: null }
  const res: any = { status(c: number) { out.status = c; return res }, json(b: any) { out.body = b; return res }, setHeader() {} }
  await handler({ method: 'POST', headers: { authorization: 'Bearer token-' + Math.random() }, body }, res)
  return out
}

describe('the server answering a question that needs the web', () => {
  let seen: { url: string; body: any }[]
  beforeEach(() => {
    seen = []
    process.env.VITE_SUPABASE_URL = 'https://x.supabase.co'; process.env.VITE_SUPABASE_ANON_KEY = 'anon'; process.env.GEMINI_API_KEY = 'g-key'
  })
  afterEach(() => { vi.unstubAllGlobals(); for (const k of ['TAVILY_API_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'GEMINI_API_KEY']) delete process.env[k] })
  const script = (web: 'tavily' | 'free' | 'down') => vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
    let b: any = null; try { b = init.body ? JSON.parse(init.body) : null } catch { /* not json */ }
    seen.push({ url, body: b })
    if (url.includes('/auth/v1/user')) return json({ id: 'u1', user_metadata: {} })
    if (url.includes('api.tavily.com')) return web === 'tavily' ? json({ results: [{ title: 'Budget 2026', url: 'https://www.reuters.com/kenya-budget', content: 'The finance minister announced VAT stays at 16 percent.' }] }) : json({}, 500)
    if (url.includes('news.google.com')) return web === 'free' ? { ok: true, status: 200, text: async () => '<rss><item><title>VAT stays at 16 percent - Nation</title><link>https://news.google.com/a</link></item></rss>' } : json({}, 500)
    if (url.includes('wikipedia.org')) return json({})
    if (url.includes('generativelanguage.googleapis.com')) return geminiReply('VAT stays at 16 percent (Reuters).')
    return json({}, 404)
  })

  it('with a Tavily key: searches first, gives the results to Gemini, and lists the sources', async () => {
    process.env.TAVILY_API_KEY = 'tvly-test'
    script('tavily')
    const r = await run({ mode: 'Meeting', notes: [{ kind: 'note', content: 'what is the latest news on the Kenya budget today' }] })
    expect(r.status).toBe(200)
    const gem = seen.find(s => s.url.includes('generativelanguage'))!
    expect(gem.body.systemInstruction.parts[0].text).toContain('WEB RESULTS, fetched just now.')
    expect(gem.body.systemInstruction.parts[0].text).toContain('VAT stays at 16 percent.')
    expect(gem.body.tools).toBeUndefined() // the results are already there, so Gemini's own search is not spent
    expect(r.body.text).toBe('VAT stays at 16 percent (Reuters).\n\nSources: [reuters.com](https://www.reuters.com/kenya-budget)')
  })
  it('without a key: Gemini searches Google itself first', async () => {
    script('down')
    const r = await run({ mode: 'Meeting', notes: [{ kind: 'note', content: 'who won the match yesterday' }] })
    expect(r.status).toBe(200)
    const gem = seen.find(s => s.url.includes('generativelanguage'))!
    expect(gem.body.tools).toEqual([{ google_search: {} }])
    expect(seen.some(s => s.url.includes('news.google.com'))).toBe(false)
  })
  it('the Web switch searches even when the question does not look current', async () => {
    process.env.TAVILY_API_KEY = 'tvly-test'
    script('tavily')
    await run({ mode: 'Meeting', web: true, notes: [{ kind: 'note', content: 'tell me about the Kenya finance bill' }] })
    expect(seen.some(s => s.url.includes('api.tavily.com'))).toBe(true)
  })
  it('an ordinary question never searches, so it stays fast and spends nothing', async () => {
    process.env.TAVILY_API_KEY = 'tvly-test'
    script('tavily')
    const r = await run({ mode: 'Meeting', notes: [{ kind: 'note', content: 'explain the medallion architecture in simple words' }] })
    expect(r.status).toBe(200)
    expect(seen.some(s => s.url.includes('api.tavily.com') || s.url.includes('news.google.com'))).toBe(false)
    expect(r.body.text).not.toContain('Sources:')
  })
  it('when Tavily is down, the free sources fill in', async () => {
    process.env.TAVILY_API_KEY = 'tvly-test'
    script('free')
    const r = await run({ mode: 'Meeting', web: true, notes: [{ kind: 'note', content: 'latest news on VAT in Kenya' }] })
    const gem = seen.find(s => s.url.includes('generativelanguage'))!
    expect(gem.body.systemInstruction.parts[0].text).toContain('VAT stays at 16 percent - Nation')
    expect(r.body.text).toContain('Sources:')
  })
})
