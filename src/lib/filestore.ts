// Where the ORIGINAL file (the PDF, the photo, the spreadsheet) is kept on this device, so tapping it in the chat opens it as it is.
// If the browser does not allow storage, the file is kept in memory until the app is closed.

export interface StoredFile { blob: Blob; name: string; type: string }

export interface FileBackend {
  get(key: string): Promise<StoredFile | undefined>
  set(key: string, value: StoredFile): Promise<void>
  del(key: string): Promise<void>
}

export function memoryFileBackend(): FileBackend {
  const m = new Map<string, StoredFile>()
  return { get: async k => m.get(k), set: async (k, v) => { m.set(k, v) }, del: async k => { m.delete(k) } }
}

function idbFileBackend(): FileBackend | null {
  if (typeof indexedDB === 'undefined') return null
  let opened: Promise<IDBDatabase> | null = null
  const open = () => (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('nova-originals', 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('files') }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  }))
  const run = async (mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<unknown> => {
    const db = await open()
    return new Promise((resolve, reject) => {
      const req = fn(db.transaction('files', mode).objectStore('files'))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return {
    get: async k => (await run('readonly', s => s.get(k))) as StoredFile | undefined,
    set: async (k, v) => { await run('readwrite', s => s.put(v, k)) },
    del: async k => { await run('readwrite', s => s.delete(k)) }
  }
}

export function createFileStore(backend: FileBackend | null = idbFileBackend()) {
  const fallback = memoryFileBackend()
  const use = async <T>(fn: (b: FileBackend) => Promise<T>): Promise<T> => {
    if (backend) { try { return await fn(backend) } catch { /* storage refused: use memory instead */ } }
    return fn(fallback)
  }
  return {
    save: (id: string, file: StoredFile) => use(b => b.set(id, file)),
    load: (id: string) => use(b => b.get(id)),
    remove: (id: string) => use(b => b.del(id))
  }
}

// One shared store for the whole app.
export const fileStore = createFileStore()
