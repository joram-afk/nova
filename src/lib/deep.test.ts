import { describe, expect, it } from 'vitest'
import { isHard } from '../../api/assist'

describe('deep thinking', () => {
  it('spends more time only on harder questions', () => {
    for (const q of ['why is the sky blue', 'solve 12 * 7', 'which option is correct', 'explain recursion']) expect(isHard(q)).toBe(true)
    for (const q of ['hello', 'thanks', 'is it am or pm']) expect(isHard(q)).toBe(false)
  })
})
