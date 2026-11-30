import { describe, expect, it } from 'vitest'
import { loadCards, loadQuiz, nextQueue, parseCards, parseQuiz, saveStudy, scoreQuiz, shuffleQuiz } from './study'

const q = (answer = 1) => ({ q: 'What is 2+2?', options: ['3', '4', '5', '6'], answer, why: 'Basic sum.' })
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } }

describe('parseQuiz', () => {
  it('reads a clean array, even inside code fences and chatter', () => {
    const raw = 'Here you go:\n```json\n' + JSON.stringify([q()]) + '\n```'
    expect(parseQuiz(raw)).toEqual([q()])
  })
  it('drops broken questions', () => {
    const raw = JSON.stringify([q(), { q: 'x', options: ['a', 'b'], answer: 0 }, { q: 'y', options: ['a', 'b', 'c', 'd'], answer: 9 }, { options: ['a', 'b', 'c', 'd'], answer: 0 }])
    expect(parseQuiz(raw)).toHaveLength(1)
  })
  it('returns an empty list for nonsense', () => {
    expect(parseQuiz('sorry, no')).toEqual([])
    expect(parseQuiz('[not json')).toEqual([])
    expect(parseQuiz('')).toEqual([])
  })
  it('caps the number of questions', () => {
    expect(parseQuiz(JSON.stringify(Array.from({ length: 30 }, () => q())), 5)).toHaveLength(5)
  })
})

describe('parseCards', () => {
  it('keeps cards with both sides', () => {
    expect(parseCards('[{"front":"Mean","back":"The average"},{"front":"x"},{"back":"y"}]')).toEqual([{ front: 'Mean', back: 'The average' }])
  })
})

describe('shuffleQuiz', () => {
  it('keeps the right answer on the right option', () => {
    for (let n = 0; n < 50; n++) {
      const s = shuffleQuiz([q(1)], () => Math.random())[0]
      expect(s.options[s.answer]).toBe('4')
      expect([...s.options].sort()).toEqual(['3', '4', '5', '6'])
    }
  })
})

describe('scoreQuiz', () => {
  it('counts right answers and lists the wrong ones', () => {
    const r = scoreQuiz([q(1), q(2)], [1, 0])
    expect(r.right).toBe(1)
    expect(r.total).toBe(2)
    expect(r.wrong).toHaveLength(1)
  })
  it('counts unanswered as wrong', () => { expect(scoreQuiz([q(1)], [null]).right).toBe(0) })
})

describe('nextQueue', () => {
  it('removes a known card and recycles one still being learned', () => {
    expect(nextQueue([0, 1, 2], true)).toEqual([1, 2])
    expect(nextQueue([0, 1, 2], false)).toEqual([1, 2, 0])
    expect(nextQueue([], true)).toEqual([])
  })
})

describe('saved sets', () => {
  it('round-trips per session and survives bad storage', () => {
    const s = memory()
    saveStudy(s, 'a', 'quiz', [q()])
    saveStudy(s, 'a', 'cards', [{ front: 'f', back: 'b' }])
    expect(loadQuiz(s, 'a')).toEqual([q()])
    expect(loadCards(s, 'a')).toEqual([{ front: 'f', back: 'b' }])
    expect(loadQuiz(s, 'other')).toEqual([])
    const broken = { getItem() { throw new Error('x') }, setItem() { throw new Error('x') } }
    expect(loadQuiz(broken, 'a')).toEqual([])
    expect(() => saveStudy(broken, 'a', 'quiz', [])).not.toThrow()
    expect(loadQuiz(null, 'a')).toEqual([])
  })
})
