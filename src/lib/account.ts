import { supabase } from './supabase'

// Sends the person to Google, then back to the app.
export async function signInWithGoogle(): Promise<string> {
  try {
    // check first, so an unfinished setup shows a message and not a page of raw error text
    const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY } })
    if (r.ok && (await r.json()).external?.google !== true) return 'Google sign-in is not switched on yet. Please use email for now.'
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })
    return error?.message ?? ''
  } catch (e) { return e instanceof Error ? e.message : 'Google sign-in failed' }
}

// Deletes the account on the server, then clears what this device kept.
export async function deleteAccount(): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession()
    const r = await fetch('/api/delete-account', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } })
    if (!r.ok) return (await r.json().catch(() => ({}))).error || 'Your account could not be deleted. Please try again.'
  } catch (e) { return e instanceof Error ? e.message : 'Your account could not be deleted.' }
  try {
    Object.keys(localStorage).filter(k => k.startsWith('nova.draft.')).forEach(k => localStorage.removeItem(k))
    indexedDB.deleteDatabase('nova-docs'); indexedDB.deleteDatabase('nova-originals')
  } catch { /* storage blocked */ }
  await supabase.auth.signOut({ scope: 'local' })
  return ''
}
