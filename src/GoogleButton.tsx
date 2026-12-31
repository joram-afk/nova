import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './lib/supabase'
import { signInWithGoogle } from './lib/account'
import { LoadButton } from './Spinner'

// Google's own button, shown on this page. Google then names this site, not the Supabase address.
// Needs VITE_GOOGLE_CLIENT_ID (the public Client ID, never the secret). Without it, or if Google's
// script is blocked, the earlier redirect button is shown instead.
const SRC = 'https://accounts.google.com/gsi/client'

function loadGoogle(): Promise<any> {
  const w = window as any
  if (w.google?.accounts?.id) return Promise.resolve(w.google.accounts.id)
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SRC
    s.async = true
    s.onload = () => w.google?.accounts?.id ? resolve(w.google.accounts.id) : reject(new Error('unavailable'))
    s.onerror = () => { s.remove(); reject(new Error('blocked')) }
    document.head.appendChild(s)
  })
}

// a one-time code that stops a copied Google token being replayed: Google gets its hash, Supabase the original
async function makeNonce() {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('')
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  return { raw, hashed: Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') }
}

export default function GoogleButton({ onError }: { onError: (m: string) => void }) {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
  const holder = useRef<HTMLDivElement>(null)
  const report = useRef(onError)
  report.current = onError
  const [fallback, setFallback] = useState(!clientId)
  const [signingIn, setSigningIn] = useState(false) // stays up until the app takes over the screen

  useEffect(() => {
    if (!clientId) return
    let closed = false
    void (async () => {
      try {
        const [google, nonce] = await Promise.all([loadGoogle(), makeNonce()])
        const el = holder.current
        if (closed || !el) return
        google.initialize({
          client_id: clientId,
          nonce: nonce.hashed,
          callback: async (r: { credential: string }) => {
            report.current('')
            setSigningIn(true)
            try {
              const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: r.credential, nonce: nonce.raw })
              if (error) { setSigningIn(false); report.current(error.message) }
            } catch (e) { setSigningIn(false); report.current(e instanceof Error ? e.message : 'Google sign-in failed') }
          }
        })
        google.renderButton(el, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'center', width: Math.min(400, el.clientWidth) })
      } catch { if (!closed) setFallback(true) }
    })()
    return () => { closed = true }
  }, [clientId])

  if (!fallback) return (
    <>
      <div className="login-gsi" ref={holder} />
      {signingIn && createPortal(<div className="signing" role="status"><i />Signing you in…</div>, document.body)}
    </>
  )
  return <LoadButton className="login-google" onClick={async () => { onError(''); const m = await signInWithGoogle(); if (m) onError(m) }}>Continue with Google</LoadButton>
}
