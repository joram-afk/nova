// Keeps a copy of each attached file in the person's private cloud folder, so it opens on their other devices too.
// The device copy is used first; the cloud is only asked when this device does not have the file.
export interface Local<T> { save(id: string, v: T): Promise<unknown>; load(id: string): Promise<T | undefined>; remove(id: string): Promise<unknown> }
export interface Cloud {
  put(name: string, blob: Blob): Promise<boolean>
  get(name: string): Promise<Blob | undefined>
  del(names: string[]): Promise<unknown>
}
export interface Flags { has(k: string): boolean; add(k: string): void }

export function withCloud<T>(local: Local<T>, cloud: Cloud, flags: Flags, suffix: string, toBlob: (v: T) => Blob, fromBlob: (b: Blob) => T | Promise<T>) {
  const sending = new Set<string>()
  // uploads once; a failure (offline, storage full) is simply tried again the next time the file is used
  async function push(id: string, value: T) {
    const name = id + suffix
    if (flags.has(name) || sending.has(name)) return
    sending.add(name)
    try { if (await cloud.put(name, toBlob(value))) flags.add(name) } catch { /* try again later */ }
    sending.delete(name)
  }
  return {
    async save(id: string, value: T) { await local.save(id, value); void push(id, value) },
    async load(id: string): Promise<T | undefined> {
      const here = await local.load(id)
      if (here !== undefined) { void push(id, here); return here }
      try {
        const blob = await cloud.get(id + suffix)
        if (!blob) return undefined
        const value = await fromBlob(blob)
        await local.save(id, value)
        flags.add(id + suffix)
        return value
      } catch { return undefined }
    },
    // sends a file added before syncing existed, without downloading anything
    async sync(id: string) { const here = await local.load(id); if (here !== undefined) await push(id, here) },
    async remove(id: string) { await local.remove(id); try { await cloud.del([id + suffix]) } catch { /* left in storage */ } }
  }
}
