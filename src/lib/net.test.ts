import { describe, expect, it } from 'vitest'
import { friendly, UNREACHABLE_TEXT } from './net'
import { finishAnswer, parseFeed, planSearch } from '../../api/assist'

describe('network errors', () => {
  it('replaces technical text and leaves other errors alone', () => {
    expect(friendly('TypeError: Failed to fetch')).toBe(UNREACHABLE_TEXT)
    expect(friendly('Wrong password')).toBe('Wrong password')
  })
})
describe('search planning', () => {
  it('uses the BBC feed for BBC news', () => {
    for (const m of ['no give me the latest updates from bbc', 'look up through bbc']) {
      const p = planSearch(m)
      expect(p.site).toBe('bbc.com')
      expect(p.feed).toContain('bbci.co.uk/news/rss')
    }
    expect(planSearch('bbc africa news').feed).toContain('/africa/')
    expect(planSearch('bbc news about Sudan')).toMatchObject({ query: 'about Sudan', site: 'bbc.com', feed: undefined })
  })
  it('reads a feed and lists only used sources', () => {
    const hits = parseFeed('<item><title><![CDATA[A story]]></title><description><![CDATA[Summary]]></description><link>https://www.bbc.com/a</link></item>')
    expect(hits[0]).toMatchObject({ title: 'A story', snippet: 'Summary' })
    expect(finishAnswer('News.\nUSED: 1', hits)).toBe('News.\n\nSources: [bbc.com](https://www.bbc.com/a)')
    expect(finishAnswer('No idea.\nUSED: none', hits)).toBe('No idea.')
  })
})
