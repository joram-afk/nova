import { friendly } from './lib/net'
import { useState } from 'react'
import { supabase } from './lib/supabase'
import { LoadButton } from './Spinner'
import { Icon } from './Icons'
import './auth.css'

export default function ResetPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setError('')
    if (pw.length < 6) { setError('Password must be at least 6 characters.'); return }
    if (pw !== confirm) { setError('Passwords do not match.'); return }
    const { error } = await supabase.auth.updateUser({ password: pw })
    if (error) setError(error.message); else onDone()
  }

  const field = (id: string, label: string, value: string, set: (v: string) => void) => (
    <>
      <label htmlFor={id}>{label}</label>
      <div className="login-pw">
        <input id={id} type={show ? 'text' : 'password'} autoComplete="new-password" value={value}
          onChange={e => set(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void save() }} />
        <button type="button" className="login-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>
          <Icon name="eye" size={20} />
        </button>
      </div>
    </>
  )

  return (
    <div className="login">
      <div className="login-card">
        <div className="login-logo">JC</div>
        <h1>Set a new password</h1>
        <p className="login-sub">Choose a new password for your account.</p>
        {field('new-password', 'New password', pw, setPw)}
        {field('confirm-password', 'Confirm new password', confirm, setConfirm)}
        <div className="login-row" />
        {error && <div className="login-error" role="alert">{friendly(error)}</div>}
        <LoadButton className="login-submit" disabled={!pw || !confirm} onClick={save}>Save password</LoadButton>
      </div>
    </div>
  )
}
