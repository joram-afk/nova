import { Icon } from './Icons'
import './shell.css'

interface Chat { id: string; title: string }
interface Props {
  open: boolean; onClose: () => void; chats: Chat[]; activeId?: string; pinned: string[]; userName: string
  onOpen: (id: string) => void; onNew: () => void; onView: (v: 'sessions' | 'profile' | 'settings') => void
}

// The side menu: a slide-in panel on phones, always visible on computers.
export default function Drawer(p: Props) {
  const go = (f: () => void) => () => { p.onClose(); f() }
  const list = [...p.chats.filter(c => p.pinned.includes(c.id)), ...p.chats.filter(c => !p.pinned.includes(c.id))].slice(0, 10)
  return (
    <>
      {p.open && <div className="drawer-back" onClick={p.onClose} />}
      <nav className={`drawer ${p.open ? 'open' : ''}`} aria-label="Menu">
        <h2>JC AI</h2>
        <div className="drawer-scroll">
          <p>Recents</p>
          {list.map(c => (
            <button key={c.id} className={c.id === p.activeId ? 'on' : ''} onClick={go(() => p.onOpen(c.id))}>
              {p.pinned.includes(c.id) && <Icon name="pin" />}<span>{c.title}</span>
            </button>
          ))}
          <button onClick={go(() => p.onView('sessions'))}><Icon name="search" /><span>View all and search</span></button>
          <p>More</p>
          <button onClick={go(() => p.onView('sessions'))}><Icon name="file" /><span>Import transcript</span></button>
          <button onClick={go(() => p.onView('profile'))}><Icon name="profile" /><span>{p.userName}</span></button>
          <a href="/privacy"><Icon name="info" /><span>Privacy</span></a>
        </div>
        <div className="drawer-foot">
          <button className="round" aria-label="Settings" onClick={go(() => p.onView('settings'))}><Icon name="settings" /></button>
          <button className="round solid" aria-label="New chat" onClick={go(p.onNew)}><Icon name="compose" /></button>
        </div>
      </nav>
    </>
  )
}

export function NewChat({ hello, text, setText, onStart }: { hello: string; text: string; setText: (t: string) => void; onStart: (t: string) => void }) {
  return (
    <div className="newchat">
      <div className="newchat-mid">
        <div className="newchat-logo">JC</div>
        <h1>{hello}</h1>
        <div className="newchat-chips">
          {['Summarise the key points about ', 'Quiz me on ', 'Explain in simple words: '].map(t => <button key={t} onClick={() => setText(t)}>{t.replace(/[ :]+$/, '')}</button>)}
        </div>
      </div>
      <div className="newchat-box">
        <textarea rows={2} value={text} placeholder="Ask JC AI anything" aria-label="Message" onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) onStart(text) } }} />
        <div>
          <button className="round" aria-label="Attach a photo or file" onClick={() => onStart('')}><Icon name="plus" /></button>
          <button className="round solid" aria-label="Send" disabled={!text.trim()} onClick={() => onStart(text)}><Icon name="arrowRight" /></button>
        </div>
      </div>
    </div>
  )
}
