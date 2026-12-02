// Where the full text of a long file is kept on this device (IndexedDB), so it can be searched later.
// If the browser does not allow it, the text is kept in memory until the app is closed.

export interface DocBackend {
  get(key: string): Promise<string | undefined>
  set(key: string, value: string): Promise<void>
  del(key: string): Promise<void>
}

export function memoryBackend(): DocBackend {
  const m = new Map<string, string>()
  return { get: async k => m.get(k), set: async (k, v) => { m.set(k, v) }, del: async k => { m.delete(k) } }
}

function idbBackend(): DocBackend | null {
  if (typeof indexedDB === 'undefined') return null
  let opened: Promise<IDBDatabase> | null = null
  const open = () => (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('nova-docs', 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('texts') }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  }))
  const run = async (mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<unknown> => {
    const db = await open()
    return new Promise((resolve, reject) => {
      const req = fn(db.transaction('texts', mode).objectStore('texts'))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return {
    get: async k => (await run('readonly', s => s.get(k))) as string | undefined,
    set: async (k, v) => { await run('readwrite', s => s.put(v, k)) },
    del: async k => { await run('readwrite', s => s.delete(k)) }
  }
}

export function createDocStore(backend: DocBackend | null = idbBackend()) {
  const fallback = memoryBackend()
  const use = async <T>(fn: (b: DocBackend) => Promise<T>): Promise<T> => {
    if (backend) { try { return await fn(backend) } catch { /* storage refused: use memory instead */ } }
    return fn(fallback)
  }
  return {
    save: (id: string, text: string) => use(b => b.set(id, text)),
    load: (id: string) => use(b => b.get(id)),
    remove: (id: string) => use(b => b.del(id))
  }
}
