import { useEffect, useState } from 'react'
import { isOffline } from './lib/net'
import './offline.css'

// A full screen if the app opens with no internet, a slim bar if the connection drops while you are using it.
export default function Offline() {
  const [offline, setOffline] = useState(isOffline)
  const [full, setFull] = useState(isOffline)
  const [back, setBack] = useState(false)
  const [still, setStill] = useState(false)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const down = () => { clearTimeout(timer); setOffline(true); setBack(false); setStill(false) }
    const up = () => { setOffline(false); setFull(false); setBack(true); timer = setTimeout(() => setBack(false), 3000) }
    window.addEventListener('offline', down)
    window.addEventListener('online', up)
    return () => { clearTimeout(timer); window.removeEventListener('offline', down); window.removeEventListener('online', up) }
  }, [])

  if (offline && full) return (
    <div className="offline-page" role="alertdialog" aria-labelledby="offline-title">
      <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3l18 18M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5-2.7M19 12.9a10 10 0 0 0-3-2M2 9a15 15 0 0 1 4.2-2.7M22 9a15 15 0 0 0-11-3.8M12 20h.01" /></svg>
      <h1 id="offline-title">You’re offline</h1>
      <p>Check your Wi-Fi or mobile data. JC AI will reconnect on its own.</p>
      <p className="offline-hint" role="status">{still ? 'Still no connection.' : ''}</p>
      <button className="offline-retry" onClick={() => { if (isOffline()) setStill(true); else window.location.reload() }}>Try again</button>
      <button className="offline-skip" onClick={() => setFull(false)}>Continue offline</button>
    </div>
  )
  if (offline) return <div className="offline-bar" role="status">You’re offline. New messages can’t be sent yet.</div>
  return back ? <div className="offline-bar back" role="status">Back online</div> : null
}
