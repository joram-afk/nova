import { afterEach, describe, expect, it, vi } from 'vitest'
import { domainOf, needsSearch, parseNewsRss, parseTavily, parseWikipedia, sourcesLine, webBlock, webSearch } from '../../api/assist'

describe('which questions search the web', () => {
  it('searches for things that change', () => {
    for (const q of [
      'what is the latest news from Kenya', 'what is the weather in Nairobi tomorrow', 'who won the match yesterday',
      'what is the current price of bitcoin', 'KES to USD exchange rate today', 'release date of the next iPhone',
      'who is the current president of Kenya', 'is Twitter still called Twitter', 'what happened in 2026',
      'when is the next Safaricom dividend', 'opening hours of Nairobi National Museum'
    ]) expect(needsSearch(q), q).toBe(true)
  })
  it('leaves timeless questions to the AI, so they stay fast and use no searches', () => {
    for (const q of [
      'explain the medallion architecture', 'what is a standard deviation', 'write a reply to my lecturer',
      'summarize the meeting', 'how do I answer tell me about yourself', 'what does recursion mean'
    ]) expect(needsSearch(q), q).toBe(false)
  })
})

describe('reading search results', () => {
  it('reads Tavily results and ignores rubbish', () => {
    const hits = parseTavily({ results: [
      { title: 'Kenya budget 2026', url: 'https://www.reuters.com/kenya-budget', content: 'The finance minister said '.repeat(60), published_date: '2026-12-05T08:00:00Z' },
      { title: 'bad link', url: 'javascript:alert(1)', content: 'x' },
      { url: 'https://example.com/a', content: 'no title' },
      null
    ] })
    expect(hits.map(h => h.url)).toEqual(['https://www.reuters.com/kenya-budget', 'https://example.com/a'])
    expect(hits[0].snippet.length).toBeLessThanOrEqual(600)
    expect(hits[0].date).toBe('2026-12-05T08:00')
    expect(hits[1].title).toBe('example.com')
    expect(parseTavily({})).toEqual([])
    expect(parseTavily(null)).toEqual([])
  })
  it('reads the Google News feed: headline, link, source and date', () => {
    const xml = `<rss><channel><item><title>Shilling steady against dollar - Business Daily</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Fri, 05 Dec 2026 07:30:00 GMT</pubDate><source url="https://www.businessdailyafrica.com">Business Daily</source></item>
      <item><title><![CDATA[Tom &amp; Jerry's "big" match]]></title><link>https://news.google.com/rss/articles/def</link></item><item><title>no link</title></item></channel></rss>`
    const hits = parseNewsRss(xml)
    expect(hits.length).toBe(2)
    expect(hits[0]).toMatchObject({ title: 'Shilling steady against dollar - Business Daily', snippet: 'Reported by Business Daily.', date: 'Fri, 05 Dec 2026' })
    expect(hits[1].title).toBe('Tom & Jerry\'s "big" match')
    expect(parseNewsRss('not xml')).toEqual([])
  })
  it('reads Wikipedia pages in search order', () => {
    const hits = parseWikipedia({ query: { pages: {
      '2': { title: 'Second page', extract: 'Second text', index: 2 },
      '1': { title: 'First page (X)', extract: 'First text', index: 1 },
      '3': { title: 'No text', index: 3 }
    } } })
    expect(hits.map(h => h.title)).toEqual(['First page (X)', 'Second page'])
    expect(hits[0].url).toBe('https://en.wikipedia.org/wiki/First_page_(X)')
    expect(parseWikipedia({})).toEqual([])
  })
})

describe('what the AI is given and what you see', () => {
  const hits = [
    { title: 'Budget day', url: 'https://www.reuters.com/a', snippet: 'Taxes rise.', date: '2026-12-05' },
    { title: 'Budget analysis', url: 'https://www.reuters.com/b', snippet: 'More detail.' },
    { title: 'Opinion', url: 'https://nation.africa/c', snippet: '' }
  ]
  it('gives numbered results with their sites and dates, and tells the AI to rely on them', () => {
    const b = webBlock(hits, ' Today is Saturday 5 December 2026.')
    expect(b).toContain('WEB RESULTS, fetched just now. Today is Saturday 5 December 2026.')
    expect(b).toContain('[1] Budget day (reuters.com, 2026-12-05)\nTaxes rise.')
    expect(b).toContain('[3] Opinion (nation.africa)')
    expect(b).toMatch(/say so plainly instead of guessing/)
  })
  it('lists each site once as a link under the answer', () => {
    expect(sourcesLine(hits)).toBe('\n\nSources: [reuters.com](https://www.reuters.com/a) · [nation.africa](https://nation.africa/c)')
    expect(sourcesLine([])).toBe('')
  })
  it('names a site from its address', () => {
    expect(domainOf('https://www.bbc.co.uk/news/1')).toBe('bbc.co.uk')
    expect(domainOf('nonsense')).toBe('')
  })
})

describe('searching', () => {
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.TAVILY_API_KEY })
  const reply = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) })
  it('asks Tavily when there is a key, and sends the key as a Bearer token', async () => {
    process.env.TAVILY_API_KEY = 'tvly-test'
    const calls: { url: string; init: any }[] = []
    vi.stubGlobal('fetch', async (url: string, init: any) => { calls.push({ url, init }); return reply({ results: [{ title: 'T', url: 'https://example.com/x', content: 'c' }] }) })
    const hits = await webSearch('what is the latest news about the budget')
    expect(hits[0].url).toBe('https://example.com/x')
    expect(calls[0].url).toBe('https://api.tavily.com/search')
    expect(calls[0].init.headers.Authorization).toBe('Bearer tvly-test')
    const sent = JSON.parse(calls[0].init.body)
    expect(sent).toMatchObject({ search_depth: 'basic', max_results: 5, topic: 'news' })
    // the same question again is answered from memory, without spending another search
    await webSearch('what is the latest news about the budget')
    expect(calls.length).toBe(1)
  })
  it('uses the free sources when there is no key', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url)
      if (url.includes('news.google.com')) return reply('<rss><item><title>Headline - Site</title><link>https://news.google.com/a</link></item></rss>')
      return reply({ query: { pages: { '1': { title: 'Topic', extract: 'About the topic.', index: 1 } } } })
    })
    const hits = await webSearch('breaking news about topic number one')
    expect(urls.some(u => u.includes('news.google.com/rss/search') && u.includes('gl=KE'))).toBe(true)
    expect(urls.some(u => u.includes('wikipedia.org'))).toBe(true)
    expect(hits.map(h => h.title)).toEqual(['Headline - Site', 'Topic'])
  })
  it('introduces itself to the free sources, as Wikipedia asks', async () => {
    const agents: string[] = []
    vi.stubGlobal('fetch', async (url: string, init: any = {}) => { agents.push(String(init.headers?.['User-Agent'])); return reply(url.includes('news.google.com') ? '<rss></rss>' : { query: { pages: {} } }) })
    await webSearch('latest news about introductions in tests')
    expect(agents.length).toBeGreaterThan(0)
    for (const a of agents) expect(a).toMatch(/^NOVA-Copilot\/1\.0 \(https:\/\/joecopilot\.vercel\.app/)
  })
  it('gives an empty list, never an error, when everything fails', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline') })
    expect(await webSearch('some question nobody can answer offline')).toEqual([])
    expect(await webSearch('hi')).toEqual([]) // too short to search
  })
})
