import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons'
import type { ReactNode } from 'react'
import { LoadButton } from './Spinner'
import { formatBytes } from './lib/files'
import './dock.css'
import Camera from './Camera'

interface Attachment { id: string; name: string; size: number; image: boolean; preview?: string; status: 'loading' | 'ready' }

interface Props {
  mode: 'Meeting' | 'Interview'
  attachments: Attachment[]
  onRemoveAttachment: (id: string) => void
  listening: boolean
  auto: boolean
  capturing: boolean
  sharing: boolean
  watching: boolean
  readBusy: boolean
  aiBusy: boolean
  hasNotes: boolean
  unanswered: boolean // something said or typed that NOVA has not answered yet
  canListen: boolean
  canShare: boolean
  pin: ReactNode
  noteText: string
  onNoteChange: (v: string) => void
  onToggleListen: () => void
  onToggleAuto: () => void
  web?: boolean // search the web for every question
  onToggleWeb?: () => void
  onSummarize: () => unknown
  onToggleShare: () => unknown
  onToggleCapture: () => unknown
  onReadNow: () => unknown
  onSnip?: () => unknown // drag a box around what to read
  onSwitchShare?: () => unknown // share a different window
  shareLabel?: string // what is being shared
  shareWhole?: boolean // the whole screen is shared
  onToggleWatch: () => void
  onFile: (f: File) => void
  onSend: () => unknown
  onStop?: () => void // set while NOVA is answering
}

// Plain one-colour icons (they take the text colour of the button they sit in).
const svgProps = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
const PlusIcon = () => <svg {...svgProps}><path d="M12 5v14M5 12h14" /></svg>
const MicIcon = () => <svg {...svgProps}><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
const StopIcon = () => <svg {...svgProps}><rect x="7" y="7" width="10" height="10" rx="2" /></svg>
const ArrowUpIcon = () => <svg {...svgProps}><path d="M12 19V5M5 12l7-7 7 7" /></svg>

// Layout, top to bottom: pinned suggestion, status strips, then one rounded input box like a messaging app:
// text on top; below it + (screenshot, share screen, meeting audio), Auto, and the mic and send buttons on the right.
export default function Dock(p: Props) {
  const [plusOpen, setPlusOpen] = useState(false)
  const [broken, setBroken] = useState<Record<string, boolean>>({}) // photos the browser could not draw
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  // Phones and tablets open their own camera app. Computers get the webcam window.
  const webcam = !window.matchMedia?.('(pointer: coarse)').matches && Boolean(navigator.mediaDevices?.getUserMedia)
  // The text box grows with what you type (up to about five lines) and shrinks back after sending.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 140) + 'px'
  }, [p.noteText])

  const showStatus = p.listening || p.capturing || p.sharing
  const suggestLabel = p.aiBusy ? 'Thinking…' : p.mode === 'Meeting' ? 'Summarize' : 'Suggest'

  return (
    <div className="dock">
      {cameraOpen && <Camera onPhoto={p.onFile} onClose={() => setCameraOpen(false)} />}
      {p.listening && p.pin && (
        <div className="pin"><div className="meta">LATEST SUGGESTION</div>{p.pin}</div>
      )}

      {showStatus && (
        <div className="status">
          {p.listening && <div className="strip warn"><span className="rec-dot" aria-hidden /> Mic is on · tell everyone being recorded</div>}
          {p.capturing && (
            <div className="strip rec">
              <span><i className="pulse" />Capturing meeting audio · use headphones</span>
              <button className="mini" onClick={p.onToggleCapture}>Stop</button>
            </div>
          )}
          {p.sharing && (
            <div className="strip share">
              <span className="share-title">{p.shareLabel ? `Sharing ${p.shareLabel}` : 'Sharing screen'} · only read text is saved</span>
              {p.shareWhole && <span className="share-hint">The whole screen is shared, so NOVA may read its own window. Switching to one window works better.</span>}
              <div className="strip-actions">
                {p.onSnip && <button className="mini" onClick={() => void p.onSnip?.()}>Snip</button>}
                <LoadButton className="mini" loading={p.readBusy} onClick={p.onReadNow}>Read now</LoadButton>
                <button className={`mini ${p.watching ? 'on' : ''}`} onClick={p.onToggleWatch}>Watch {p.watching ? 'on' : 'off'}</button>
                {p.onSwitchShare && <button className="mini" onClick={() => void p.onSwitchShare?.()}>Switch</button>}
                <button className="mini" onClick={p.onToggleShare}>Stop</button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="chatbox">
        {p.attachments.length > 0 && (
          <div className="attach-row">
            {p.attachments.map(a => {
              const square = a.image && !broken[a.id] // photos are small squares; if a photo cannot be drawn it becomes a named chip
              return (
                <div className={`attach-chip ${square ? 'img' : ''} ${a.status}`} key={a.id}>
                  {a.status === 'loading' ? <span className="attach-spin" aria-label="Opening the file" />
                    : square && a.preview ? <img src={a.preview} alt={a.name} onError={() => setBroken(b => ({ ...b, [a.id]: true }))} />
                    : <span className="attach-ico"><Icon name="file" /></span>}
                  {!square && <span className="attach-name"><span>{a.name}</span><small>{a.status === 'loading' ? 'Opening…' : formatBytes(a.size)}</small></span>}
                  <button aria-label={`Remove ${a.name}`} onClick={() => p.onRemoveAttachment(a.id)}><Icon name="close" /></button>
                </div>
              )
            })}
          </div>
        )}
        <textarea
          ref={inputRef}
          className="chatbox-input"
          rows={1}
          enterKeyHint="send"
          placeholder={p.attachments.length > 0 ? 'Add a message, or just press send…' : p.mode === 'Meeting' ? 'Feel free to ask anything' : 'Ask me…'}
          value={p.noteText}
          onChange={e => p.onNoteChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void p.onSend() } }}
        />
        <div className="chatbox-row">
          <div className="plus-wrap">
            <button className="chat-btn" onClick={() => setPlusOpen(o => !o)} aria-label="Add" aria-expanded={plusOpen}><PlusIcon /></button>
            {plusOpen && (
              <>
                <div className="menu-backdrop" onClick={() => setPlusOpen(false)} />
                <div className="plus-menu" role="menu">
                  <label className="plus-item" role="menuitem">
                    <span className="ico"><Icon name="image" /></span>Photo or screenshot
                    <input type="file" hidden multiple accept="image/*" onChange={e => { const fs = Array.from(e.target.files ?? []); setPlusOpen(false); fs.forEach(f => p.onFile(f)); e.target.value = '' }} />
                  </label>
                  <label className="plus-item" role="menuitem">
                    <span className="ico"><Icon name="file" /></span>Document or file
                    <input type="file" hidden multiple onChange={e => { const fs = Array.from(e.target.files ?? []); setPlusOpen(false); fs.forEach(f => p.onFile(f)); e.target.value = '' }} />
                  </label>
                  {webcam ? (
                    <button className="plus-item" role="menuitem" onClick={() => { setPlusOpen(false); setCameraOpen(true) }}>
                      <span className="ico"><Icon name="camera" /></span>Camera
                    </button>
                  ) : (
                    <label className="plus-item" role="menuitem">
                      <span className="ico"><Icon name="camera" /></span>Camera
                      <input type="file" hidden accept="image/*" capture="environment" onChange={e => { const f = e.target.files?.[0]; setPlusOpen(false); if (f) p.onFile(f); e.target.value = '' }} />
                    </label>
                  )}
                  {p.canShare && (
                    <button className="plus-item" role="menuitem" onClick={() => { setPlusOpen(false); void p.onToggleShare() }}>
                      <span className="ico"><Icon name="monitor" /></span>{p.sharing ? 'Stop sharing screen' : 'Share screen'}
                    </button>
                  )}
                  {p.canShare && (
                    <button className="plus-item" role="menuitem" onClick={() => { setPlusOpen(false); void p.onToggleCapture() }}>
                      <span className="ico"><Icon name="audio" /></span>{p.capturing ? 'Stop meeting audio' : 'Meeting audio'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
          <div className="dock-row sub">
            <button className={`toggle ${p.auto ? 'on' : ''}`} role="switch" aria-checked={p.auto} onClick={p.onToggleAuto}>
              <span className="knob" />Auto
            </button>
            {p.onToggleWeb && (
              <button className={`toggle web-toggle ${p.web ? 'on' : ''}`} role="switch" aria-checked={Boolean(p.web)} onClick={p.onToggleWeb} title="Search the web for every question">
                <Icon name="globe" />Web
              </button>
            )}
            {!p.auto && (
              <LoadButton className="ghost" loading={p.aiBusy} disabled={!p.hasNotes} onClick={p.onSummarize}>{!p.aiBusy && <Icon name="sparkles" />}{suggestLabel}</LoadButton>
            )}
          </div>
          <span className="chatbox-spacer" />
          {p.canListen ? (
            <button className={`chat-btn ${p.listening ? 'on' : ''}`} onClick={p.onToggleListen} aria-label={p.listening ? 'Stop listening' : 'Start listening'}>
              {p.listening ? <StopIcon /> : <MicIcon />}
            </button>
          ) : <small className="muted">Voice needs Chrome or Edge</small>}
          {p.onStop ? <button type="button" className="chat-send stop" title="Stop" aria-label="Stop the answer" onClick={p.onStop} /> : <LoadButton className="chat-send" title="Send and get NOVA's answer" loading={p.aiBusy} disabled={(!p.noteText.trim() && !p.unanswered && p.attachments.length === 0) || p.attachments.some(a => a.status === 'loading')} onClick={p.onSend}>
            {p.aiBusy ? null : <ArrowUpIcon />}
          </LoadButton>}
        </div>
      </div>
    </div>
  )
}
