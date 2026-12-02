import { describe, expect, it } from 'vitest'
import { nextToasts, toastMs } from './toast'

describe('toastMs', () => {
  it('keeps good news short and problems longer', () => {
    expect(toastMs('good', 'Saved')).toBeLessThan(toastMs('info', 'Saved'))
    expect(toastMs('info', 'Saved')).toBeLessThan(toastMs('bad', 'Saved'))
  })
  it('gives long messages more time, up to a limit', () => {
    expect(toastMs('bad', 'x'.repeat(100))).toBeGreaterThan(toastMs('bad', 'x'))
    expect(toastMs('bad', 'x'.repeat(5000))).toBe(12000)
  })
})

describe('nextToasts', () => {
  it('replaces a repeated message instead of stacking it', () => {
    const list = nextToasts([{ id: 1, text: 'a' }], { id: 2, text: 'a' })
    expect(list).toEqual([{ id: 2, text: 'a' }])
  })
  it('shows at most three', () => {
    let list: { id: number; text: string }[] = []
    for (let i = 0; i < 6; i++) list = nextToasts(list, { id: i, text: 'm' + i })
    expect(list.map(t => t.id)).toEqual([3, 4, 5])
  })
})
