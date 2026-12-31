import { useState } from 'react'
import { Icon } from './Icons'
import { THEMES } from './lib/settings'
import type { Settings } from './lib/settings'
import { LoadButton } from './Spinner'
import './appearance.css'
import { allowNotifications, getPref, installApp, setPref } from './lib/device'
import type { ReactNode } from 'react'
import type { IconName } from './Icons'

const LANGS: [string, string][] = [
  ['', 'Device default'], ['en-KE', 'English (Kenya)'], ['en-US', 'English (US)'],
  ['en-GB', 'English (UK)'], ['sw-KE', 'Kiswahili (Kenya)']
]
const SPEEDS: [number, string][] = [[20, 'Fast'], [40, 'Normal'], [90, 'Relaxed']]
const CHUNKS: [number, string][] = [[20, 'Live'], [30, 'Normal'], [60, 'Saver']]

interface Props { settings: Settings; onChange: (s: Settings) => unknown; name: string; email: string; account: ReactNode; onSignOut: () => void }

const GROUPS: [string, IconName][][] = [
  [['Account', 'profile']],
  [['Appearance', 'palette'], ['Your JC AI', 'sparkles'], ['Capabilities', 'bag'], ['Notifications', 'bell'], ['Privacy', 'shield'], ['Wellbeing', 'heart']],
  [['App', 'phone']]
]

export default function SettingsPage({ settings, onChange, name, email, account, onSignOut }: Props) {
  const [open, setOpen] = useState('')
  const [rules, setRules] = useState(settings.instructions ?? '')
  const [notify, setNotify] = useState(getPref('notify') === 'on')
  const [pause, setPause] = useState(getPref('break'))
  const [note, setNote] = useState('')
  const [draft, setDraft] = useState('')
  const memories = settings.memories ?? []
  const learned = settings.learned ?? []
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v })
  const sw = (on: boolean, flip: () => void) => (
    <button className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} onClick={flip}><span className="knob" />{on ? 'On' : 'Off'}</button>
  )
  async function addMemory() {
    const t = draft.trim()
    if (!t) return
    await onChange({ ...settings, memories: [...memories, t].slice(-40) })
    setDraft('')
  }
  const forget = (i: number) => void onChange({ ...settings, memories: memories.filter((_, k) => k !== i) })
  const forgetLearned = (i: number) => void onChange({ ...settings, learned: learned.filter((_, k) => k !== i) })

  async function flipNotify() {
    const on = !notify && await allowNotifications()
    setNote(!notify && !on ? 'Notifications are blocked. Allow them for this site in your browser settings.' : '')
    setPref('notify', on ? 'on' : ''); setNotify(on)
  }

  if (!open) return (
    <section className="page settings-menu">
      <h2>Settings</h2>
      <button className="who" onClick={() => setOpen('Account')}>
        <b>{(name || email || 'J')[0].toUpperCase()}</b><span><strong>{name || 'Your name'}</strong><small>{email}</small></span>
      </button>
      {GROUPS.map((g, i) => <div className="group" key={i}>{g.map(([label, icon]) => <button key={label} onClick={() => { setNote(''); setOpen(label) }}><Icon name={icon} /> {label}</button>)}</div>)}
      <div className="group"><button className="out" onClick={onSignOut}><Icon name="logout" /> Sign out</button></div>
    </section>
  )

  return (
    <section className="page settings-menu">
      <button className="back" onClick={() => setOpen('')}><Icon name="arrowLeft" /> Settings</button>
      {open !== 'Account' && <h2>{open}</h2>}
      {open === 'Account' && account}
      {open === 'Appearance' && <>
      <div className="card">
        <h3>Appearance</h3>
        <div className="theme-grid">
          {THEMES.map(t => (
            <button key={t.id} data-preview={t.id} className={`theme-tile${settings.theme === t.id ? ' on' : ''}`} onClick={() => set('theme', t.id)}>
              <span className="sw"><i /><i /><i /></span>{t.name}
            </button>
          ))}
        </div>
      </div>
      </>}
      {open === 'Your JC AI' && <>
      <div className="card">
        <h3>Custom instructions</h3>
        <p>How JC AI should answer you, in every chat.</p>
        <textarea className="field" rows={4} maxLength={1000} placeholder="For example: use simple English and Kenyan examples." value={rules} onChange={e => setRules(e.target.value)} />
        <LoadButton className="start-button" disabled={rules === (settings.instructions ?? '')} onClick={() => set('instructions', rules.trim())}>Save instructions</LoadButton>
      </div>
      <div className="card">
        <div className="setting">
          <div className="lbl"><strong>AI mode</strong><small>Smart thinks harder and answers better, a few seconds slower. Fast replies quicker.</small></div>
          <div className="seg">
            <button className={settings.brain === 'fast' ? 'on' : ''} onClick={() => set('brain', 'fast')}>Fast</button>
            <button className={settings.brain === 'smart' ? 'on' : ''} onClick={() => set('brain', 'smart')}>Smart</button>
          </div>
        </div>
        <div className="setting">
          <div className="lbl"><strong>Answer length</strong><small>Short gives quick bullets. Detailed gives fuller answers.</small></div>
          <div className="seg">
            <button className={settings.style === 'short' ? 'on' : ''} onClick={() => set('style', 'short')}>Short</button>
            <button className={settings.style === 'detailed' ? 'on' : ''} onClick={() => set('style', 'detailed')}>Detailed</button>
          </div>
        </div>
        <div className="setting">
          <div className="lbl"><strong>Learn from my chats</strong><small>After a chat, JC AI notes lasting facts about you (skills, goals, preferences) to personalise future answers. It ignores other people's details. You can remove anything it learns.</small></div>
          {sw(settings.learn !== false, () => set('learn', settings.learn === false))}
        </div>
      </div>
      <div className="card">
        <h3>Memory</h3>
        <p>Things JC AI should remember about you, like your background, skills and goals. It uses them to tailor its answers. Saved only in your account.</p>
        <textarea className="field" rows={4} maxLength={500} value={draft} onChange={e => setDraft(e.target.value)} />
        <LoadButton className="start-button" disabled={!draft.trim() || memories.length >= 40} onClick={addMemory}>Save</LoadButton>
        {memories.length === 0
          ? <p>No memories yet.</p>
          : <ul className="memlist">{memories.map((m, i) => <li key={i}><span>{m}</span><button className="ghost" aria-label="Forget this" onClick={() => forget(i)}><Icon name="close" /></button></li>)}</ul>}
        {learned.length > 0 && (
          <>
            <div className="sub">Learned about you</div>
            <ul className="memlist">{learned.map((m, i) => <li key={i}><span>{m}</span><button className="ghost" aria-label="Forget this" onClick={() => forgetLearned(i)}><Icon name="close" /></button></li>)}</ul>
          </>
        )}
      </div>
      </>}
      {open === 'Capabilities' && <>
      <div className="card">
        <h3>Listening</h3>
        <div className="setting">
          <div className="lbl"><strong>Language</strong><small>What JC AI expects to hear. Applies the next time you tap Listen.</small></div>
          <select className="field" style={{ maxWidth: 200 }} value={settings.lang} onChange={e => set('lang', e.target.value)}>
            {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="setting">
          <div className="lbl"><strong>Keep screen awake</strong><small>Stops the screen turning off while JC AI is listening.</small></div>
          {sw(settings.wake, () => set('wake', !settings.wake))}
        </div>
        <div className="setting">
          <div className="lbl"><strong>Device audio delay</strong><small>How often captured audio (laptop only) becomes text. Live feels quicker but uses more of your free AI quota.</small></div>
          <div className="seg">{CHUNKS.map(([v, l]) => <button key={v} className={settings.chunk === v ? 'on' : ''} onClick={() => set('chunk', v)}>{l}</button>)}</div>
        </div>
      </div>
      <div className="card">
        <h3>Suggestions</h3>
        <div className="setting">
          <div className="lbl"><strong>Auto-suggest on by default</strong><small>Whether each new chat starts with Auto switched on.</small></div>
          {sw(settings.autoDefault, () => set('autoDefault', !settings.autoDefault))}
        </div>
        <div className="setting">
          <div className="lbl"><strong>Suggestion speed</strong><small>Minimum wait between automatic suggestions. Longer saves your free AI quota.</small></div>
          <div className="seg">{SPEEDS.map(([v, l]) => <button key={v} className={settings.interval === v ? 'on' : ''} onClick={() => set('interval', v)}>{l}</button>)}</div>
        </div>
      </div>
      </>}
      {open === 'Notifications' && <div className="card">
        <div className="setting">
          <div className="lbl"><strong>Answer ready</strong><small>Tells you when an answer arrives while you are in another app or tab. This device only.</small></div>
          {sw(notify, () => void flipNotify())}
        </div>
      </div>}
      {open === 'Privacy' && <div className="card">
        <p>Your chats and files are stored in your account. To answer you, they are sent to AI services, some of which may use what is sent. Do not share sensitive information.</p>
        <p><a href="/privacy">Read the privacy page</a></p>
        <p>To delete your chats or account, open Account.</p>
      </div>}
      {open === 'Wellbeing' && <div className="card">
        <div className="setting">
          <div className="lbl"><strong>Break reminder</strong><small>A short reminder after this long with JC AI on screen.</small></div>
          <div className="seg">{[['', 'Off'], ['30', '30 min'], ['60', '1 hour']].map(([v, l]) => <button key={l} className={pause === v ? 'on' : ''} onClick={() => { setPref('break', v); setPause(v) }}>{l}</button>)}</div>
        </div>
      </div>}
      {open === 'App' && <div className="card">
        <button className="start-button" onClick={async () => setNote(await installApp())}>Install app</button>
        <button className="ghost" onClick={() => window.location.reload()}>Reload to update</button>
        <p>JC AI, an AI assistant built by Joe. All rights reserved.</p>
      </div>}
      {note && <p role="status">{note}</p>}
    </section>
  )
}
