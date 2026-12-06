import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icons'
import { LoadButton } from './Spinner'
import RichText from './RichText'
import { highlight, hitLabel, searchTerms, snippet } from './lib/search'
import type { Hit } from './lib/search'

export interface Row { id: string; title: string; mode: 'Meeting' | 'Interview'; created_at: string; noteCount?: number }

interface Props {
  sessions: Row[]
  onOpen: (s: Row) => void
  onDelete: (id: string) => Promise<void>
  onRename: (id: string, title: string) => Promise<void>
  onSearch?: (q: string) => Promise<Hit[]> // looks inside every session: notes, replies, files
  onAsk?: (q: string, hits: Hit[]) => Promise<string> // NOVA answers from what was found
}

export default function SessionList({ sessions, onOpen, onDelete, onRename, onSearch, onAsk }: Props) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'All' | 'Meeting' | 'Interview'>('All')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [results, setResults] = useState<Hit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [answer, setAnswer] = useState('')
  const searchRef = useRef(onSearch)
  searchRef.current = onSearch

  const shown = useMemo(
    () => sessions.filter(s => (filter === 'All' || s.mode === filter) && s.title.toLowerCase().includes(q.trim().toLowerCase())),
    [sessions, q, filter]
  )
  const byId = useMemo(() => new Map(sessions.map(s => [s.id, s])), [sessions])
  const terms = useMemo(() => searchTerms(q), [q])

  // Looking inside the sessions starts when you stop typing, and only for a real word.
  useEffect(() => {
    const term = q.trim()
    setAnswer('')
    if (!searchRef.current || term.length < 3) { setResults(null); setSearching(false); return }
    let alive = true
    setSearching(true)
    const t = setTimeout(() => {
      searchRef.current!(term).then(r => { if (alive) setResults(r) }).catch(() => { if (alive) setResults([]) }).finally(() => { if (alive) setSearching(false) })
    }, 400)
    return () => { alive = false; clearTimeout(t) }
  }, [q])

  const found = (results ?? []).filter(h => byId.has(h.sessionId) && (filter === 'All' || byId.get(h.sessionId)!.mode === filter))

  return (
    <>
      <div className="toolbar">
        <div className="search-box">
          <Icon name="search" />
          <input className="field" placeholder="Search sessions and everything in them" value={q} onChange={e => setQ(e.target.value)} aria-label="Search sessions" />
        </div>
        <div className="seg">
          {(['All', 'Meeting', 'Interview'] as const).map(f => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f}</button>
          ))}
        </div>
      </div>

      {q.trim().length >= 3 && onSearch && (
        <div className="found">
          <div className="found-head">
            <strong>Found in your sessions</strong>
            {searching && <span className="attach-spin" aria-label="Searching" />}
          </div>
          {!searching && found.length === 0 && <div className="muted found-none">Nothing inside your sessions matches those words.</div>}
          {found.slice(0, 12).map(h => {
            const s = byId.get(h.sessionId)!
            return (
              <button key={h.noteId + ':' + h.text.length} className="hit" onClick={() => onOpen(s)}>
                <span className="hit-top"><strong>{s.title}</strong><small>{hitLabel(h.kind, h.text)}</small></span>
                <span className="hit-text">{highlight(snippet(h.text, terms), terms).map((p, i) => p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>)}</span>
              </button>
            )
          })}
          {onAsk && found.length > 0 && !answer && (
            <LoadButton className="ghost ask-all" onClick={async () => { setAnswer(await onAsk(q.trim(), found)) }}><Icon name="sparkles" /> Ask NOVA about these</LoadButton>
          )}
          {answer && <div className="found-answer"><div className="meta">NOVA</div><RichText text={answer} /></div>}
        </div>
      )}

      <div className="list">
        {sessions.length === 0 && <div className="empty">No sessions yet.<br />Start one from the Dashboard.</div>}
        {sessions.length > 0 && shown.length === 0 && !(onSearch && q.trim().length >= 3) && <div className="empty">No session titles match your search.</div>}
        {shown.map(s => (
          <div className="row" key={s.id}>
            {editing === s.id ? (
              <input className="field" autoFocus value={draft} onChange={e => setDraft(e.target.value)} />
            ) : (
              <button className="row-main" onClick={() => onOpen(s)}>
                <strong>{s.title}</strong>
                <small><span className="badge">{s.mode.toUpperCase()}</span> {new Date(s.created_at).toLocaleString()}{typeof s.noteCount === 'number' ? ` · ${s.noteCount} ${s.noteCount === 1 ? 'note' : 'notes'}` : ''}</small>
              </button>
            )}
            <div className="row-actions">
              {editing === s.id ? (
                <>
                  <LoadButton className="start-button small" disabled={!draft.trim()} onClick={async () => { await onRename(s.id, draft.trim()); setEditing(null) }}>Save</LoadButton>
                  <button className="ghost" onClick={() => setEditing(null)}>Cancel</button>
                </>
              ) : (
                <>
                  <button className="ghost icon-btn" title="Rename" aria-label={`Rename ${s.title}`} onClick={() => { setEditing(s.id); setDraft(s.title) }}><Icon name="pencil" /></button>
                  <LoadButton className="ghost" title="Delete" onClick={() => onDelete(s.id)}>Delete</LoadButton>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
