// Permanently deletes the signed-in person's own account. Their sessions and notes go with it (on delete cascade).
// Needs SUPABASE_SERVICE_ROLE_KEY in Vercel. That key is secret: never give it a VITE_ name.
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const url = process.env.VITE_SUPABASE_URL
  const anon = process.env.VITE_SUPABASE_ANON_KEY
  const admin = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !anon || !admin) return res.status(500).json({ error: 'Account deletion is not set up yet.' })

  const token = String(req.headers.authorization || '').replace('Bearer ', '').trim()
  if (!token) return res.status(401).json({ error: 'Please sign in again' })
  // the account to delete comes only from the checked sign-in token, never from the request body
  const who = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } })
  const user: any = who.ok ? await who.json().catch(() => null) : null
  if (!user?.id) return res.status(401).json({ error: 'Please sign in again' })

  const gone = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
    method: 'DELETE', headers: { apikey: admin, Authorization: `Bearer ${admin}` }
  })
  if (!gone.ok) {
    console.log('delete account failed', gone.status)
    return res.status(502).json({ error: 'Your account could not be deleted. Please try again.' })
  }
  return res.status(200).json({ ok: true })
}
