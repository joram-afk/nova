import { useRef, useState } from 'react'
import { Icon } from './Icons'
import { approximateNote, extractFileText, fileKind, fileTypeLabel, formatBytes, unsupportedMessage } from './lib/files'
import { extractPdfText } from './lib/pdf'
import { SKILLS_TEXT_MAX, emptySkills, hasSkills } from './lib/skills'
import type { Skills as SkillsData, SkillFile } from './lib/skills'

interface Props {
  initial: SkillsData
  last: SkillsData // the skills saved most recently in any session, offered for reuse
  onSave: (s: SkillsData) => void | Promise<void>
  onClose: () => void
  onMessage: (kind: 'good' | 'bad' | 'info', text: string) => void
}

const same = (a: SkillsData, b: SkillsData) => JSON.stringify(a) === JSON.stringify(b)

// Skills: your CV, a job description, course notes, a whole textbook. Documents of any kind and any size are read
// completely and kept on this device. JC AI is given the parts that matter for each question.
export function SkillsPanel({ initial, last, onSave, onClose, onMessage }: Props) {
  const [text, setText] = useState(initial.text)
  const [files, setFiles] = useState<SkillFile[]>(initial.files)
  const [reading, setReading] = useState<string[]>([]) // names of files being read
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const draft: SkillsData = { text, files }

  async function addFiles(list: File[]) {
    for (const f of list) {
      const kind = fileKind(f.name, f.type)
      if (kind === 'image' || kind === 'audio') { onMessage('bad', `${f.name} is ${kind === 'image' ? 'a picture' : 'a sound file'}. Skills are documents. To use a picture or recording, share it in the chat.`); continue }
      const refusal = unsupportedMessage(kind, f.name)
      if (refusal) { onMessage('bad', refusal); continue }
      setReading(r => [...r, f.name])
      try {
        const body = (await extractFileText(f, extractPdfText)).trim() // the whole file, every page
        if (!body) onMessage('bad', kind === 'pdf' ? `${f.name} has no selectable text (it may be a scan). Copy its text and paste it into the box instead.` : `JC AI found no readable text in ${f.name}.`)
        else {
          setFiles(cur => [...cur, { id: Math.random().toString(36).slice(2), name: f.name, size: f.size, text: body }])
          const note = approximateNote(kind, f.name)
          if (note) onMessage('info', note)
        }
      } catch (e) {
        onMessage('bad', e instanceof Error ? e.message : `Could not read ${f.name}. It may be too big for this device's memory.`)
      } finally { setReading(r => { const i = r.indexOf(f.name); return i < 0 ? r : [...r.slice(0, i), ...r.slice(i + 1)] }) }
    }
  }

  async function save(s: SkillsData) {
    setSaving(true)
    try { await onSave(s); onClose() } finally { setSaving(false) }
  }

  const busy = reading.length > 0
  const nearLimit = text.length > SKILLS_TEXT_MAX * 0.9
  return (
    <div className="skills-panel" role="region" aria-label="Skills">
      <h3>Skills</h3>
      <p>Add anything JC AI should know or be good at: your CV, the job description, course notes, even a whole textbook. Documents of any kind and any size are read completely, and JC AI uses the parts that matter for each question.</p>
      <textarea value={text} maxLength={SKILLS_TEXT_MAX} onChange={e => setText(e.target.value)} placeholder="e.g. I am a data analyst with 3 years of experience. The job is…" aria-label="Notes for JC AI" />
      {nearLimit && <small className="skills-limit">{text.length.toLocaleString()} of {SKILLS_TEXT_MAX.toLocaleString()} letters. Add longer text as a document instead.</small>}

      {(files.length > 0 || busy) && (
        <ul className="skills-files">
          {files.map(f => (
            <li key={f.id} className="skill-file">
              <Icon name="file" />
              <span className="skill-name"><span>{f.name}</span><small>{[fileTypeLabel(f.name), formatBytes(f.size)].join(' · ')}</small></span>
              <button className="ghost icon-btn" aria-label={`Remove ${f.name}`} onClick={() => setFiles(cur => cur.filter(x => x.id !== f.id))}><Icon name="close" /></button>
            </li>
          ))}
          {reading.map((n, i) => (
            <li key={'r' + i} className="skill-file reading">
              <span className="attach-spin" aria-hidden />
              <span className="skill-name"><span>{n}</span><small>Reading the whole file…</small></span>
            </li>
          ))}
        </ul>
      )}

      <div className="skills-row">
        <button className="primary-sm" disabled={busy || saving} onClick={() => void save(draft)}>Save</button>
        <button className="ghost" disabled={busy} onClick={() => input.current?.click()}><Icon name="plus" /> Add documents</button>
        <input ref={input} type="file" multiple hidden onChange={e => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; void addFiles(fs) }} />
        {hasSkills(last) && !same(last, draft) && <button className="ghost" disabled={busy} onClick={() => { setText(last.text); setFiles(last.files) }}>Use my last skills</button>}
        {hasSkills(draft) && <button className="ghost" disabled={busy || saving} onClick={() => { const e = emptySkills(); setText(e.text); setFiles(e.files); void save(e) }}>Clear all</button>}
        <button className="ghost" onClick={onClose}>Cancel</button>
      </div>
    </div>
  )
}
