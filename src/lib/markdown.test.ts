import { describe, expect, it } from 'vitest'
import { normalizeMath } from './markdown'

describe('normalizeMath', () => {
  it('turns \\( \\) and \\[ \\] into $ and $$', () => {
    expect(normalizeMath('so \\(x^2\\) here')).toBe('so $x^2$ here')
    expect(normalizeMath('\\[a+b\\]')).toContain('$$\na+b\n$$')
  })
  it('escapes money but not formulas', () => {
    expect(normalizeMath('It costs $5 and $10.')).toBe('It costs \\$5 and \\$10.')
    expect(normalizeMath('Pay $1,200.50 today')).toBe('Pay \\$1,200.50 today')
    expect(normalizeMath('Let $x^2$ and $2x$ be')).toBe('Let $x^2$ and $2x$ be')
    expect(normalizeMath('Compute $5 + 3$ now')).toBe('Compute $5 + 3$ now')
  })
  it('leaves code untouched', () => {
    expect(normalizeMath('Use `echo $5` in bash')).toBe('Use `echo $5` in bash')
    expect(normalizeMath('```js\nconst a = "$5"\n```')).toBe('```js\nconst a = "$5"\n```')
  })
  it('keeps existing display maths and escaped dollars', () => {
    expect(normalizeMath('$$\\frac{a}{b}$$')).toBe('$$\\frac{a}{b}$$')
    expect(normalizeMath('already \\$5')).toBe('already \\$5')
  })
  it('handles empty input', () => { expect(normalizeMath('')).toBe('') })
})
