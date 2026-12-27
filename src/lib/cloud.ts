import { supabase } from './supabase'
import { createFileStore } from './filestore'
import type { StoredFile } from './filestore'
import { createDocStore } from './docstore'
import { withCloud } from './sync'
import type { Cloud, Flags } from './sync'

const bucket = () => supabase.storage.from('attachments')
// every person has a folder named after their account; the storage rules allow nothing outside it
const folder = async () => (await supabase.auth.getSession()).data.session?.user.id

const cloud: Cloud = {
  async put(name, blob) {
    const uid = await folder()
    if (!uid) return false
    const { error } = await bucket().upload(`${uid}/${name}`, blob, { contentType: blob.type || 'application/octet-stream' })
    if (error && !/exists|duplicate/i.test(error.message)) { console.log('sync upload failed', error.message); return false }
    return true
  },
  async get(name) {
    const uid = await folder()
    if (!uid) return undefined
    const { data } = await bucket().download(`${uid}/${name}`)
    return data ?? undefined
  },
  async del(names) {
    const uid = await folder()
    if (uid && names.length) await bucket().remove(names.map(n => `${uid}/${n}`))
  }
}

const flags: Flags = {
  has: k => { try { return localStorage.getItem(`nova.synced.${k}`) === '1' } catch { return false } },
  add: k => { try { localStorage.setItem(`nova.synced.${k}`, '1') } catch { /* will upload again, which is harmless */ } }
}

export const fileStore = withCloud<StoredFile>(createFileStore(), cloud, flags, '', f => f.blob, blob => ({ blob, name: '', type: blob.type }))
export const docStore = withCloud<string>(createDocStore(), cloud, flags, '.txt', t => new Blob([t], { type: 'text/plain' }), b => b.text())

// Used when chats are deleted, so their files do not stay behind.
export async function removeCloudFiles(noteIds: string[]) {
  try { await cloud.del(noteIds.flatMap(id => [id, `${id}.txt`])) } catch { /* left in storage */ }
}
export async function removeAllCloudFiles() {
  try {
    const uid = await folder()
    if (!uid) return
    for (let round = 0; round < 20; round++) {
      const { data } = await bucket().list(uid, { limit: 100 })
      if (!data?.length) return
      const { error } = await bucket().remove(data.map(f => `${uid}/${f.name}`))
      if (error) return
    }
  } catch { /* left in storage */ }
}
