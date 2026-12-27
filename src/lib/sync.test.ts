import { describe, expect, it } from 'vitest'
import { withCloud } from './sync'

function device(remote: Map<string, Blob>) {
  const here = new Map<string, string>(), sent = new Set<string>()
  return withCloud<string>(
    { save: async (k, v) => { here.set(k, v) }, load: async k => here.get(k), remove: async k => { here.delete(k) } },
    { put: async (k, b) => { remote.set(k, b); return true }, get: async k => remote.get(k), del: async ks => ks.forEach(k => remote.delete(k)) },
    { has: k => sent.has(k), add: k => { sent.add(k) } }, '.txt', t => new Blob([t]), b => b.text())
}

describe('file sync', () => {
  it('opens on a second device what the first one added', async () => {
    const remote = new Map<string, Blob>()
    await device(remote).save('n1', 'hello')
    await new Promise(r => setTimeout(r))
    const second = device(remote)
    expect(await second.load('n1')).toBe('hello')
    await second.remove('n1')
    expect(remote.size).toBe(0)
  })
})
