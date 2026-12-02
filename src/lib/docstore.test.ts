import { describe, expect, it } from 'vitest'
import { createDocStore, memoryBackend } from './docstore'

describe('docstore', () => {
  it('saves, loads and removes text', async () => {
    const s = createDocStore(memoryBackend())
    await s.save('n1', 'long text')
    expect(await s.load('n1')).toBe('long text')
    await s.remove('n1')
    expect(await s.load('n1')).toBeUndefined()
  })
  it('falls back to memory when the browser store fails', async () => {
    const broken = { get: async () => { throw new Error('x') }, set: async () => { throw new Error('x') }, del: async () => { throw new Error('x') } }
    const s = createDocStore(broken)
    await s.save('n1', 'kept in memory')
    expect(await s.load('n1')).toBe('kept in memory')
  })
})
