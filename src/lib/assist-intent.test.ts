import { describe, expect, it } from 'vitest'
import { codeAnswer, needsCalc } from '../../api/assist'

describe('which questions get real calculation', () => {
  it('uses it for maths, statistics and money questions', () => {
    for (const q of [
      'Calculate the standard deviation of 4, 8, 15, 16, 23, 42',
      'what is 17 * 23 + 4',
      'Find the median and variance of this data: 3 5 9 11',
      'convert 5 miles to kilometres',
      'If I borrow 50000 at 12% for 3 years what is the compound interest?',
      'what is 15% of 2400',
      'solve 2x + 3 = 11',
      'Is this t-test result significant at 5%?',
      'how many days between 3 March and 19 October'
    ]) expect(needsCalc(q), q).toBe(true)
  })
  it('leaves everyday questions alone, so they stay fast', () => {
    for (const q of [
      'What does that mean?',
      'Explain the medallion architecture',
      'Summarize the meeting',
      'Write a reply to my lecturer',
      'what is the capital of Kenya',
      'Tell me about yourself for the interview',
      'that is not what I mean'
    ]) expect(needsCalc(q), q).toBe(false)
  })
})

describe('reading a reply that ran code', () => {
  const part = (o: object) => o
  it('takes the words and ignores the code and its raw output', () => {
    const data = { candidates: [{ content: { parts: [part({ text: 'I ran the numbers. ' }), part({ executableCode: { language: 'PYTHON', code: 'print(1)' } }), part({ codeExecutionResult: { outcome: 'OUTCOME_OK', output: '1\n' } }), part({ text: 'The answer is 1.' })] } }] }
    expect(codeAnswer(data)).toBe('I ran the numbers. The answer is 1.')
  })
  it('falls back to what the code printed when there are no words', () => {
    const data = { candidates: [{ content: { parts: [part({ executableCode: { code: 'print(42)' } }), part({ codeExecutionResult: { output: '42\n' } })] } }] }
    expect(codeAnswer(data)).toBe('42')
  })
  it('copes with an empty or odd reply', () => {
    expect(codeAnswer({})).toBe('')
    expect(codeAnswer(null)).toBe('')
    expect(codeAnswer({ candidates: [{ content: {} }] })).toBe('')
  })
})
