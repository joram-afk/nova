import { useEffect, useRef, useState } from 'react'
import './features.css'
import { speakable, speechChunks, draftKey } from './lib/speak'

// Grey placeholders while lists and messages load.
export function Skeleton({ rows = 4 }: { rows?: number }) {
  return <div className="skeleton" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} />)}</div>
}

// Ideas for an empty chat. Tapping one puts it in the message box so it can be finished or sent.
export function Starters({ mode, onPick }: { mode: string; onPick: (t: string) => void }) {
  const ideas = mode === 'Interview'
    ? ['Ask me common interview questions for ', 'Help me introduce myself for the role of ', 'What questions should I ask the interviewer?']
    : ['Summarise the key points about ', 'Quiz me on ', 'Explain in simple words: ']
  return <div className="starters">{ideas.map(t => <button key={t} type="button" onClick={() => onPick(t)}>{t.replace(/[ :]+$/, '')}</button>)}</div>
}

// Reads an answer with the device's own voice. Free, and needs no server.
export function ReadAloud({ text, lang }: { text: string; lang?: string }) {
  const [on, setOn] = useState(false)
  const mine = useRef(false)
  useEffect(() => () => { if (mine.current) window.speechSynthesis?.cancel() }, [])
  if (typeof window === 'undefined' || !window.speechSynthesis) return null
  const done = () => { mine.current = false; setOn(false) }
  function toggle() {
    const s = window.speechSynthesis
    s.cancel()
    if (on) return done()
    const parts = speechChunks(speakable(text))
    if (!parts.length) return
    parts.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part)
      if (lang && lang !== 'auto') u.lang = lang
      u.onerror = done // also fires when another answer takes over
      if (i === parts.length - 1) u.onend = done
      s.speak(u)
    })
    mine.current = true; setOn(true)
  }
  return <button type="button" className="copy act" aria-pressed={on} onClick={toggle}>{on ? 'Stop reading' : 'Listen'}</button>
}

// Keeps a half-typed message for each chat, even after a refresh.
export function useDraft(id: string | undefined, text: string, setText: (t: string) => void) {
  const loaded = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!id) { loaded.current = undefined; return }
    try {
      if (loaded.current !== id) { loaded.current = id; setText(localStorage.getItem(draftKey(id)) ?? ''); return }
      if (text) localStorage.setItem(draftKey(id), text); else localStorage.removeItem(draftKey(id))
    } catch { /* storage blocked: the message just is not kept */ }
  }, [id, text])
}

// Paste (Ctrl+V) or drag files onto an open chat.
export function useDropAndPaste(active: boolean, add: (f: File) => void) {
  const addRef = useRef(add)
  addRef.current = add
  useEffect(() => {
    if (!active) return
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault() }
    const drop = (e: DragEvent) => {
      if (e.defaultPrevented || !hasFiles(e)) return
      e.preventDefault()
      Array.from(e.dataTransfer?.files ?? []).forEach(f => addRef.current(f))
    }
    const paste = (e: ClipboardEvent) => {
      const images = Array.from(e.clipboardData?.files ?? []).filter(f => f.type.startsWith('image/'))
      if (!images.length) return // ordinary text pastes as usual
      e.preventDefault()
      images.forEach(f => addRef.current(f))
    }
    window.addEventListener('dragover', over); window.addEventListener('drop', drop); window.addEventListener('paste', paste)
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); window.removeEventListener('paste', paste) }
  }, [active])
}
