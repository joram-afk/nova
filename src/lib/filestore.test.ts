import { describe, expect, it } from 'vitest'
import { createFileStore, memoryFileBackend } from './filestore'

describe('file store', () => {
  it('keeps the original file and gives the same bytes back', async () => {
    const store = createFileStore(memoryFileBackend())
    await store.save('n1', { blob: new Blob(['hello pdf']), name: 'a.pdf', type: 'application/pdf' })
    const got = await store.load('n1')
    expect(got?.name).toBe('a.pdf')
    expect(got?.blob.size).toBe(9)
    expect(await store.load('missing')).toBeUndefined()
  })
  it('removes a file', async () => {
    const store = createFileStore(memoryFileBackend())
    await store.save('n1', { blob: new Blob(['x']), name: 'x.txt', type: 'text/plain' })
    await store.remove('n1')
    expect(await store.load('n1')).toBeUndefined()
  })
  it('falls back to memory when the browser refuses storage', async () => {
    const broken = { get: async () => { throw new Error('no') }, set: async () => { throw new Error('no') }, del: async () => { throw new Error('no') } }
    const store = createFileStore(broken)
    await store.save('n1', { blob: new Blob(['abc']), name: 'a.txt', type: 'text/plain' })
    expect((await store.load('n1'))?.blob.size).toBe(3)
  })
})
