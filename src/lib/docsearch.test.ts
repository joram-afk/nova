import { describe, expect, it } from 'vitest'
import { chunkText, pickExcerpts, rankChunks, sampleEvenly, splitForSections, tokenize } from './docsearch'

const book = [
  'Chapter 1. Introduction to descriptive statistics. The mean is the average of the values.',
  'Chapter 2. Probability. A coin toss has two outcomes, heads and tails, each with probability one half.',
  'Chapter 3. The normal distribution. About 68 percent of values fall within one standard deviation of the mean.',
  'Chapter 4. Hypothesis testing. A p-value below 0.05 is usually called statistically significant.'
]

describe('tokenize', () => {
  it('lowercases and drops filler words', () => {
    expect(tokenize('What is the P-value of a test?')).toEqual(['value', 'test'])
  })
})

describe('chunkText', () => {
  it('keeps pieces near the size and loses nothing', () => {
    const text = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} ` + 'word '.repeat(60)).join('\n\n')
    const chunks = chunkText(text, 800)
    expect(chunks.every(c => c.length <= 800)).toBe(true)
    expect(chunks.join(' ')).toContain('Paragraph 29')
    expect(chunks.length).toBeGreaterThan(5)
  })
  it('splits one giant paragraph', () => {
    expect(chunkText('x'.repeat(5000), 1800).length).toBe(3)
  })
})

describe('rankChunks', () => {
  it('puts the passage that answers the question first', () => {
    const r = rankChunks('what is a p-value and significance?', book)
    expect(r[0].index).toBe(3)
  })
  it('finds the normal distribution passage', () => {
    expect(rankChunks('standard deviation percent', book)[0].index).toBe(2)
  })
  it('returns nothing when nothing matches or the question has no real words', () => {
    expect(rankChunks('zebra giraffe', book)).toEqual([])
    expect(rankChunks('what is the', book)).toEqual([])
  })
})

describe('pickExcerpts', () => {
  const doc = { name: 'Stats.pdf', text: book.join('\n\n') }
  it('returns the matching parts labelled with the file name', () => {
    const out = pickExcerpts('p-value significant', [doc])
    expect(out).toContain('FILE EXCERPTS from "Stats.pdf"')
    expect(out).toContain('statistically significant')
  })
  it('stays inside the budget', () => {
    const big = { name: 'Big', text: Array.from({ length: 200 }, (_, i) => `section ${i} mean value ` + 'filler '.repeat(200)).join('\n\n') }
    expect(pickExcerpts('mean value', [big], 5000).length).toBeLessThan(6000)
  })
  it('returns an empty string when nothing matches', () => {
    expect(pickExcerpts('zebra', [doc])).toBe('')
  })
  it('searches several files at once', () => {
    const out = pickExcerpts('probability coin', [doc, { name: 'Other.docx', text: 'Cooking: boil the rice for ten minutes.' }])
    expect(out).toContain('Stats.pdf')
    expect(out).not.toContain('Other.docx')
  })
})

describe('sampleEvenly', () => {
  it('covers the start, middle and end of a long text', () => {
    const text = 'A'.repeat(50000) + 'B'.repeat(50000) + 'C'.repeat(50000)
    const s = sampleEvenly(text, 6000, 6)
    expect(s).toContain('A')
    expect(s).toContain('B')
    expect(s).toContain('C')
    expect(s.length).toBeLessThan(6200)
  })
  it('returns short text unchanged', () => { expect(sampleEvenly('short', 100)).toBe('short') })
})

describe('splitForSections', () => {
  it('keeps every part under the size and in order, with nothing lost', () => {
    const text = Array.from({ length: 400 }, (_, i) => `Para ${i} ` + 'text '.repeat(100)).join('\n\n')
    const parts = splitForSections(text, 20000)
    expect(parts.every(p => p.length <= 20000)).toBe(true)
    expect(parts.length).toBeGreaterThan(2)
    const joined = parts.join('\n\n')
    for (let i = 0; i < 400; i += 37) expect(joined).toContain(`Para ${i} `)
    expect(joined.indexOf('Para 5 ')).toBeLessThan(joined.indexOf('Para 399 '))
  })
  it('returns one part for short text', () => { expect(splitForSections('hello', 1000)).toEqual(['hello']) })
})
