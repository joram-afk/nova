import { describe, expect, it } from 'vitest'
import { isDefaultTitle, pickAutoTitle, titleFrom, titleFromFileName } from './titles'

describe('default titles', () => {
  it('knows the names the app gives', () => {
    expect(isDefaultTitle('Meeting 12/4/2026')).toBe(true)
    expect(isDefaultTitle('Interview 1/2/26')).toBe(true)
    expect(isDefaultTitle('Imported meeting 3/12/2026')).toBe(true)
    expect(isDefaultTitle('Meeting 2026-12-04')).toBe(true) // other countries write the date differently
    expect(isDefaultTitle('Interview 04.12.2026')).toBe(true)
    expect(isDefaultTitle('Statistics revision')).toBe(false)
    expect(isDefaultTitle('Meeting with Alice')).toBe(false)
  })
})

describe('titles from the first message', () => {
  it('makes a short title and drops the filler', () => {
    expect(titleFrom('Hey JC AI, can you explain the difference between a mean and a median?')).toBe('The difference between a mean and a median')
    expect(titleFrom('What is the medallion architecture in data engineering?')).toBe('What is the medallion architecture in data') // cut at a word, to 48 letters
  })
  it('stops at the first sentence and keeps it short', () => {
    expect(titleFrom('Prepare me for a data analyst interview. I have three years of experience.')).toBe('Prepare me for a data analyst interview')
    const long = titleFrom('Summarise everything the lecturer said about hypothesis testing, confidence intervals and the central limit theorem today')!
    expect(long.length).toBeLessThanOrEqual(48)
    expect(long.endsWith(' ')).toBe(false)
  })
  it('never ends on a joining word', () => {
    expect(titleFrom('Explain the difference between a mean and a median with an example')).toBe('The difference between a mean and a median')
    expect(titleFrom('What is the medallion architecture in data engineering?')).toBe('What is the medallion architecture in data')
  })
  it('ignores greetings and one-word messages', () => {
    expect(titleFrom('hi')).toBeNull()
    expect(titleFrom('Hello JC AI')).toBeNull()
    expect(titleFrom('   ')).toBeNull()
    expect(titleFrom('')).toBeNull()
  })
})

describe('titles from files and notes', () => {
  it('uses a file name without the extension', () => {
    expect(titleFromFileName('BDSC_1101_Lecture_4_Data Aqcusition.pdf')).toBe('BDSC 1101 Lecture 4 Data Aqcusition')
    expect(titleFromFileName('a.p')).toBeNull()
  })
  it('prefers what you wrote, skips photos, and falls back to a file', () => {
    expect(pickAutoTitle([{ kind: 'note', content: '▣ Image shared · a.png' }, { kind: 'note', content: 'How do I calculate a standard deviation?' }])).toBe('How do I calculate a standard deviation')
    expect(pickAutoTitle([{ kind: 'note', content: 'hi' }, { kind: 'screen', content: '[File: Week 3 notes.pdf · 246 kB]\nBody' }])).toBe('Week 3 notes')
    expect(pickAutoTitle([{ kind: 'transcript', content: 'We should start now everyone' }])).toBeNull()
    expect(pickAutoTitle([])).toBeNull()
  })
})
