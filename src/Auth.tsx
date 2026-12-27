import { friendly } from './lib/net'
import { signInWithGoogle } from './lib/account'
import { useState } from 'react'
import { Icon } from './Icons'
import './auth.css'
import { supabase } from './lib/supabase'
import { LoadButton } from './Spinner'

const EXISTS = 'This email already has an account. Please sign in instead.'

export default function Auth() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [signUp, setSignUp] = useState(false)
  const [error, setError] = useState('')
  const [popup, setPopup] = useState<{ title: string; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    setError('')
    const mail = email.trim().toLowerCase()
    if (signUp && password !== confirm) { setError('Passwords do not match.'); return }
    const { data, error } = signUp
      ? await supabase.auth.signUp({ email: mail, password })
      : await supabase.auth.signInWithPassword({ email: mail, password })
    if (error) { setError(/already|registered/i.test(error.message) ? EXISTS : error.message); return }
    // Supabase hides duplicates by returning a user with no identities.
    if (signUp && data.user && (data.user.identities?.length ?? 0) === 0) { setError(EXISTS); return }
    if (signUp && !data.session) setPopup({ title: 'Check your email', text: `We sent a confirmation link to ${mail}. Open it to finish creating your account.` })
  }
  const ready = Boolean(email.trim()) && password.length >= 6 && (!signUp || confirm.length >= 6)
  async function run() {
    if (busy || !ready) return
    setBusy(true)
    try { await submit() } finally { setBusy(false) }
  }
  async function forgot() {
    setError('')
    const mail = email.trim().toLowerCase()
    if (!mail) { setError('No email input.'); return }
    const { error } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: window.location.origin })
    if (error) setError(error.message)
    else setPopup({ title: 'Reset link sent', text: `If an account exists for ${mail}, a link to reset your password is on its way.` })
  }
  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') void run() }

  const eye = (
    <button type="button" className="login-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>
      <Icon name="eye" size={20} />
    </button>
  )

  return (
    <div className="login">
      <div className="login-card">
        <div className="login-logo">JC</div>
        <h1>{signUp ? 'Create account' : 'Login Nova Copilot'}</h1>
        <p className="login-sub">{signUp ? 'Enter your details to get started.' : 'Welcome back. Sign in to continue.'}</p>

        <label htmlFor="login-email">Email</label>
        <input id="login-email" type="email" placeholder="you@example.com" autoComplete="email"
          value={email} onChange={e => setEmail(e.target.value)} onKeyDown={enter} />

        <label htmlFor="login-password">Password</label>
        <div className="login-pw">
          <input id="login-password" type={show ? 'text' : 'password'} placeholder="6+ characters"
            autoComplete={signUp ? 'new-password' : 'current-password'}
            value={password} onChange={e => setPassword(e.target.value)} onKeyDown={enter} />
          {eye}
        </div>

        {signUp && (
          <>
            <label htmlFor="login-confirm">Confirm password</label>
            <div className="login-pw">
              <input id="login-confirm" type={show ? 'text' : 'password'} autoComplete="new-password"
                value={confirm} onChange={e => setConfirm(e.target.value)} onKeyDown={enter} />
              {eye}
            </div>
          </>
        )}

        <div className="login-row">
          {!signUp && <LoadButton className="login-link" onClick={forgot}>Forgot password?</LoadButton>}
        </div>
        {error && <div className="login-error" role="alert">{friendly(error)}</div>}
        <LoadButton className="login-submit" loading={busy} disabled={!ready} onClick={run}>{signUp ? 'Sign up' : 'Sign in'}</LoadButton>
        <LoadButton className="login-google" onClick={async () => { setError(''); const m = await signInWithGoogle(); if (m) setError(m) }}>Continue with Google</LoadButton>
        <div className="login-switch">
          {signUp ? 'Have an account? ' : 'New here? '}
          <button type="button" className="login-link" onClick={() => { setSignUp(!signUp); setError(''); setConfirm('') }}>
            {signUp ? 'Sign in' : 'Create an account'}
          </button>
        </div>
      </div>

      {popup && (
        <div className="login-overlay" onKeyDown={e => { if (e.key === 'Escape') setPopup(null) }}>
          <div className="login-popup" role="dialog" aria-modal="true" aria-labelledby="popup-title" aria-describedby="popup-text">
            <div className="login-mail">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
            </div>
            <h2 id="popup-title">{popup.title}</h2>
            <p id="popup-text">{popup.text}</p>
            <button type="button" className="login-submit" autoFocus onClick={() => setPopup(null)}>Got it</button>
          </div>
        </div>
      )}
    </div>
  )
}
