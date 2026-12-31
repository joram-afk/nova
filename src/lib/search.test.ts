import { describe, expect, it } from 'vitest'
import { askContext, fileCandidates, highlight, hitLabel, rankHits, searchTerms, snippet } from './search'

const c = (noteId: string, text: string, kind = 'note', sessionId = 's1') => ({ noteId, sessionId, kind, text })

describe('search terms', () => {
  it('keeps the useful words, longest first, without repeats', () => {
    const t = searchTerms('What did the lecturer say about medallion layers?')
    expect(t.slice(0, 3)).toEqual(['medallion', 'lecturer', 'layers']) // longest first
    expect(t).not.toContain('the'); expect(new Set(t).size).toBe(t.length)
    expect(searchTerms('layers layers layers')).toEqual(['layers'])
    expect(searchTerms('the and is')).toEqual([])
  })
})

describe('ranking', () => {
  const list = [
    c('1', 'The bronze layer stores raw data. Silver is cleaned. Gold is for reporting. This is the medallion architecture.'),
    c('2', 'We talked about lunch and the weather today.'),
    c('3', 'Medallion layers: bronze, silver and gold, each layer improves quality.', 'ai', 's2')
  ]
  it('puts the best match first and leaves out notes that share no word', () => {
    const hits = rankHits('medallion layers', list)
    expect(hits.map(h => h.noteId)).toEqual(['3', '1'])
    expect(hits[0].sessionId).toBe('s2')
    expect(rankHits('zebra', list)).toEqual([])
  })
  it('respects the limit', () => { expect(rankHits('medallion', list, 1).length).toBe(1) })
  it('splits a long file into pieces so the right paragraph is found', () => {
    const book = Array.from({ length: 40 }, (_, i) => `Chapter ${i}. ` + 'filler words here. '.repeat(60)).join('\n\n') + '\n\nThe secret passphrase is turquoise elephant.'
    const pieces = fileCandidates('f1', 's1', book)
    expect(pieces.length).toBeGreaterThan(5)
    const top = rankHits('turquoise elephant', pieces)[0]
    expect(top.text).toContain('turquoise elephant')
    expect(top.kind).toBe('file')
  })
})

describe('showing a match', () => {
  const text = 'a '.repeat(100) + 'the medallion architecture has three layers ' + 'b '.repeat(100)
  it('shows a stretch around the match with ellipses', () => {
    const s = snippet(text, ['medallion'], 120)
    expect(s).toContain('medallion architecture')
    expect(s.startsWith('…') && s.endsWith('…')).toBe(true)
    expect(s.length).toBeLessThanOrEqual(122)
  })
  it('shows replies as plain words, without the Markdown marks', () => {
    expect(snippet('## Mean vs median\n\nThe **mean** is the `average`.\n- first\n- second', ['mean'])).toBe('Mean vs median The mean is the average. first second')
  })
  it('returns short text whole', () => { expect(snippet('short text here', ['text'])).toBe('short text here') })
  it('marks the matching words, whatever their case', () => {
    expect(highlight('The Medallion layers', ['medallion', 'layers'])).toEqual([
      { text: 'The ', hit: false }, { text: 'Medallion', hit: true }, { text: ' ', hit: false }, { text: 'layers', hit: true }
    ])
    expect(highlight('nothing', [])).toEqual([{ text: 'nothing', hit: false }])
    expect(highlight('a (b) c', ['(b)'])[1]).toEqual({ text: '(b)', hit: true }) // special characters are safe
  })
})

describe('labels and the question context', () => {
  it('names each kind of note', () => {
    expect(hitLabel('ai')).toBe('JC AI'); expect(hitLabel('transcript')).toBe('Heard'); expect(hitLabel('screen')).toBe('On screen')
    expect(hitLabel('file')).toBe('File'); expect(hitLabel('note', '▣ Image shared · a.png')).toBe('Image'); expect(hitLabel('note', 'hello')).toBe('You')
  })
  it('puts the best passages in, with their session names, within the budget', () => {
    const hits = [0, 1, 2, 3].map(i => ({ ...c('n' + i, 'x'.repeat(2000)), score: 4 - i, sessionTitle: 'Session ' + i }))
    const out = askContext(hits, 4500)
    expect(out).toContain('From "Session 0" (You):')
    expect(out).toContain('Session 1')
    expect(out).not.toContain('Session 3')
  })
})
