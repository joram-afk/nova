import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons'
import { extractFileText, fileKind, fileTypeLabel } from './lib/files'
import { extractPdfText, openPdfForView } from './lib/pdf'
import { docStore, fileStore } from './lib/cloud'
import type { StoredFile } from './lib/filestore'

// A file or photo in the chat: only the file itself is shown. Tap it to open it as it is.
// The original is kept on the device and in the person's private cloud folder (lib/cloud.ts).

// The viewer shows this many letters of a text file at most, so a huge file cannot freeze the phone.
const VIEW_CHARS = 1_000_000

interface BubbleProps {
  id: string
  name: string
  info: string // e.g. "PDF · 246 kB"
  image?: boolean
  savedText: string // what the chat saved, shown only if the original is not on this device
  loadFullText: () => Promise<string | undefined>
}

export function FileBubble({ id, name, info, image, savedText, loadFullText }: BubbleProps) {
  const [open, setOpen] = useState(false)
  const [thumb, setThumb] = useState('')
  // files added before syncing existed are sent up when their chat is opened on the device that has them
  useEffect(() => { void fileStore.sync(id).catch(() => undefined); void docStore.sync(id).catch(() => undefined) }, [id])
  useEffect(() => {
    if (!image) return
    let url = ''
    let alive = true
    void fileStore.load(id).then(f => { if (f && alive) { url = URL.createObjectURL(f.blob); setThumb(url) } })
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [id, image])
  return (
    <>
      {image && thumb ? (
        <button className="file-bubble photo" onClick={() => setOpen(true)} aria-label={`Open ${name}`}>
          <img src={thumb} alt={name} onError={() => setThumb('')} />
        </button>
      ) : (
        <button className="file-bubble" onClick={() => setOpen(true)} aria-label={`Open ${name}`}>
          <span className="file-ico" aria-hidden><Icon name={image ? 'image' : 'file'} size="1.3em" /></span>
          <span className="file-name"><span>{name}</span>{info && <small>{info}</small>}</span>
        </button>
      )}
      {open && <FileViewer id={id} name={name} savedText={savedText} loadFullText={loadFullText} onClose={() => setOpen(false)} />}
    </>
  )
}

function FileViewer({ id, name, savedText, loadFullText, onClose }: { id: string; name: string; savedText: string; loadFullText: () => Promise<string | undefined>; onClose: () => void }) {
  const [stored, setStored] = useState<StoredFile | null | undefined>(undefined) // undefined: still looking
  useEffect(() => {
    let alive = true
    void fileStore.load(id).then(f => { if (alive) setStored(f ?? null) })
    return () => { alive = false }
  }, [id])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  // Hands the original file to the phone, which opens it in the app that handles that kind of file.
  function openInApp() {
    if (!stored) return
    const url = URL.createObjectURL(stored.blob)
    const a = document.createElement('a')
    a.href = url; a.download = name
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const kind = fileKind(name, stored?.type ?? '')
  return (
    <div className="viewer" role="dialog" aria-label={name}>
      <header className="viewer-bar">
        <button className="viewer-x" onClick={onClose} aria-label="Close"><Icon name="arrowLeft" size="1.3em" /></button>
        <div className="viewer-title"><span>{name}</span><small>{fileTypeLabel(name, stored?.type ?? '')}</small></div>
        {stored && <button className="viewer-open" onClick={openInApp}>Open in app</button>}
      </header>
      <div className="viewer-body">
        {stored === undefined ? <p className="viewer-note">Opening…</p>
          : stored === null ? <SavedText savedText={savedText} loadFullText={loadFullText} />
          : kind === 'image' ? <ImageView blob={stored.blob} name={name} />
          : kind === 'pdf' ? <PdfView blob={stored.blob} />
          : <TextView stored={stored} name={name} />}
      </div>
    </div>
  )
}

function ImageView({ blob, name }: { blob: Blob; name: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u) }, [blob])
  return url ? <img className="viewer-img" src={url} alt={name} /> : null
}

// Text, code, tables, web pages: shown exactly as written. Word, Excel and PowerPoint files cannot be drawn by a
// browser, so their words are shown here, and "Open in app" gives the real file to the phone.
function TextView({ stored, name }: { stored: StoredFile; name: string }) {
  const [text, setText] = useState<string | undefined>(undefined)
  const [err, setErr] = useState('')
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const kind = fileKind(name, stored.type)
        const t = kind === 'text' || kind === 'html' ? await stored.blob.text()
          : await extractFileText(new File([stored.blob], name, { type: stored.type }), extractPdfText)
        if (alive) setText(t)
      } catch (e) { if (alive) setErr(e instanceof Error ? e.message : 'Could not show this file here. Use Open in app.') }
    })()
    return () => { alive = false }
  }, [stored, name])
  if (err) return <p className="viewer-note">{err}</p>
  if (text === undefined) return <p className="viewer-note">Opening…</p>
  const cut = text.length > VIEW_CHARS
  return (
    <>
      <pre className="viewer-text">{cut ? text.slice(0, VIEW_CHARS) : text}</pre>
      {cut && <p className="viewer-note">This file is very long, so only its first part is shown here. Tap Open in app to see all of it.</p>}
    </>
  )
}

function SavedText({ savedText, loadFullText }: { savedText: string; loadFullText: () => Promise<string | undefined> }) {
  const [text, setText] = useState(savedText)
  useEffect(() => { let alive = true; void loadFullText().then(t => { if (alive && t) setText(t) }); return () => { alive = false } }, [loadFullText])
  return (
    <>
      <p className="viewer-note">{text ? 'The original has not synced yet, so its saved text is shown here. Open this chat on the device that added it, while online.' : 'The original has not synced yet. Open this chat on the device that added it, while online.'}</p>
      {text && <pre className="viewer-text">{text.length > VIEW_CHARS ? text.slice(0, VIEW_CHARS) : text}</pre>}
    </>
  )
}

// A PDF drawn page by page, exactly as it looks. Only the pages near the screen are drawn, so a long book stays light.
function PdfView({ blob }: { blob: Blob }) {
  const [pages, setPages] = useState(0)
  const [err, setErr] = useState('')
  const doc = useRef<Awaited<ReturnType<typeof openPdfForView>> | null>(null)
  useEffect(() => {
    let alive = true
    openPdfForView(blob).then(d => {
      if (!alive) { d.close(); return }
      doc.current = d; setPages(d.pages)
    }).catch(e => { if (alive) setErr(e instanceof Error ? e.message : 'Could not open this PDF.') })
    return () => { alive = false; doc.current?.close(); doc.current = null }
  }, [blob])
  if (err) return <p className="viewer-note">{err}</p>
  if (!pages) return <p className="viewer-note">Opening…</p>
  return <div className="pdf-pages">{Array.from({ length: pages }, (_, i) => <PdfPage key={i} n={i + 1} doc={doc} />)}</div>
}

function PdfPage({ n, doc }: { n: number; doc: React.MutableRefObject<Awaited<ReturnType<typeof openPdfForView>> | null> }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [height, setHeight] = useState(0)
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    let busy = false
    const io = new IntersectionObserver(entries => {
      const near = entries[entries.length - 1].isIntersecting
      const c = canvas.current
      if (!c) return
      if (near && !busy) {
        busy = true
        void doc.current?.draw(n, c, el.clientWidth).then(() => { setHeight(c.clientHeight); setDrawn(true) }).catch(() => undefined).finally(() => { busy = false })
      } else if (!near && !busy) {
        // far from the screen: give the memory back and keep the page's height so the scrollbar does not jump
        c.width = 0; c.height = 0; setDrawn(false)
      }
    }, { rootMargin: '1200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [n, doc])
  return (
    <div ref={box} className={`pdf-page ${drawn ? 'drawn' : ''}`} style={{ minHeight: drawn ? undefined : (height || 420) }}>
      <canvas ref={canvas} />
      <span className="pdf-no">{n}</span>
    </div>
  )
}

// Editing a message you sent. Like editing in Claude: change the words, save, and ask JC AI again if you want a new answer.
export function NoteEditor({ initial, canAsk, onSave, onCancel }: { initial: string; canAsk: boolean; onSave: (text: string, ask: boolean) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial)
  const ta = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const el = ta.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } }, [])
  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px' } }, [text])
  const t = text.trim()
  return (
    <div className="note-edit">
      <textarea ref={ta} value={text} onChange={e => setText(e.target.value)} rows={2} aria-label="Edit your message" />
      <div className="note-edit-row">
        <button onClick={onCancel}>Cancel</button>
        <button disabled={!t || t === initial.trim()} onClick={() => onSave(t, false)}>Save</button>
        {canAsk && <button className="primary" disabled={!t} onClick={() => onSave(t, true)}>Save and ask again</button>}
      </div>
    </div>
  )
}
