import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session as AuthSession } from '@supabase/supabase-js'
import { supabase, configured } from './lib/supabase'
import { assistFetch } from './lib/assist'
import Auth from './Auth'
import { SR, speechSupported } from './lib/speech'
import { downsample, encodeWav, joinChunks, peakLevel } from './lib/audio'
import SessionList from './SessionList'
import ResetPassword from './ResetPassword'
import { friendly, isOffline, OFFLINE_TEXT } from './lib/net'
import { ReadAloud, Skeleton, Starters, useDraft, useDropAndPaste } from './Features'
import { notifyAnswer, watchBreaks } from './lib/device'
import Drawer, { NewChat } from './Shell'
import { draftKey } from './lib/speak'
import Dock from './Dock'
import { LoadButton, Thinking } from './Spinner'
import { DEFAULTS, applyTheme } from './lib/settings'
import type { Settings } from './lib/settings'
import './extra.css'
import './composer.css'
import './nova-extras.css'
import { extractPdfText } from './lib/pdf'
import RichText, { preloadRich } from './RichText'
import { DB_NOTE_CHARS, extractFileText, FULL_PASS_CHARS, fileKind, fileNote, fileTypeLabel, imageNote, MAX_AUDIO_BYTES, MAX_FILE_BYTES, parseFileNote, parseImageNote, PREVIEW_CHARS, SECTION_CHARS, unsupportedMessage } from './lib/files'
import type { FileKind } from './lib/files'
import { createDocStore } from './lib/docstore'
import { docStore, fileStore, removeAllCloudFiles, removeCloudFiles } from './lib/cloud'
import { FileBubble, NoteEditor } from './Files'
import { afterRead, captureProfile, decideWatch, detailScore, DETAIL_H, DETAIL_W, grayOf, newWatch, SAME_SCREEN, textSimilarity, THUMB_H, THUMB_W, WATCH } from './lib/screen'
import type { Profile as CaptureProfile, WatchState } from './lib/screen'
import { pickExcerpts, sampleEvenly, splitForSections } from './lib/docsearch'
import { nextToasts, toastMs } from './lib/toast'
import type { ToastKind } from './lib/toast'
import './files.css'
import './toast.css'
// Screens most people open rarely load only when they are opened, so the app starts faster on a phone.
const Profile = lazy(() => import('./Profile'))
const SettingsPage = lazy(() => import('./Settings'))
const Study = lazy(() => import('./Study'))
const SkillsPanel = lazy(() => import('./Skills').then(m => ({ default: m.SkillsPanel })))
const SnipOverlay = lazy(() => import('./Snip').then(m => ({ default: m.SnipOverlay })))
const MAX_ATTACHMENTS = 20
const loadExporter = () => import('./lib/exporter') // the Word and PDF writers
const waiting = <div className="lazy-wait" role="status">Loading…</div>
import { LANGS, QUICK, QUICK_KEYS, buildContext, loadLang, saveLang, srLang } from './lib/prep'
import { cleanSkills, createSkillsStore, emptySkills, hasSkills, skillsContext } from './lib/skills'
import type { Skills } from './lib/skills'
import { Icon } from './Icons'
import { isDefaultTitle, pickAutoTitle } from './lib/titles'
import { askContext, fileCandidates, rankHits, searchTerms } from './lib/search'
import type { Candidate, Hit } from './lib/search'
import type { Lang, QuickKey } from './lib/prep'

type Mode = 'Meeting' | 'Interview'
type View = 'dashboard' | 'sessions' | 'profile' | 'settings'
interface Row { id: string; title: string; mode: Mode; created_at: string }
type ReadResult = 'new' | 'same' | 'failed' | 'skipped'
interface Attached { id: string; file: File; kind: FileKind; status: 'loading' | 'ready'; preview?: string; text?: string; jpeg?: string }
interface Note { id: string; content: string; kind: 'note' | 'transcript' | 'ai' | 'screen'; created_at: string }

const canShare = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia
// Cloud microphone: record the mic ourselves and have the AI turn it into text. Works where the browser's live speech API does not.
const cloudMicSupported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia &&
  typeof window !== 'undefined' && !!((window as any).AudioContext || (window as any).webkitAudioContext)
// Set by the Windows desktop shell (desktop/preload.js). Undefined in a normal browser.
const desktop: any = typeof window !== 'undefined' ? (window as any).desktop : undefined
const store: Storage | null = (() => { try { return window.localStorage } catch { return null } })()
const MIC_CHUNK_MS = 8000
const MIC_MIN_PEAK = 0.02 // quieter than this counts as silence and is not sent (low enough for a lecture played from the phone speaker)
interface CloudMic { stream: MediaStream; ctx: AudioContext; node: ScriptProcessorNode; timer: ReturnType<typeof setInterval>; chunks: Float32Array[]; sess: Row | null; meter?: ReturnType<typeof setInterval> }

// A note can arrive after its session was deleted (a slow transcription, an AI answer, a screen read).
// There is nowhere to save it, so background saves drop it quietly instead of showing a database error.
const sessionGone = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === '23503' || /foreign key/i.test(e.message || ''))
const GONE_MESSAGE = 'This chat no longer exists. Go back and start a new one.'

// ---- Page addresses: /dashboard, /sessions, /profile, /settings ----
const PATHS: Record<View, string> = { dashboard: '/dashboard', sessions: '/chats', profile: '/profile', settings: '/settings' }
// The Windows shell may load the app from a file, where changing the address would break it.
const routed = typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)
function viewFromPath(p: string): View {
  const seg = p.replace(/\/+$/, '').toLowerCase()
  if (seg === '/sessions') return 'sessions' // old bookmarks still open
  return (Object.keys(PATHS) as View[]).find(v => PATHS[v] === seg) ?? 'dashboard'
}

// ---- Typing effect: reveal an answer word by word, like someone writing it ----
// While the text is half written, close an open **bold** so it never flashes as raw asterisks.
function fixPartial(t: string): string {
  const stars = (t.match(/\*\*/g) || []).length
  if (stars % 2 === 0) return t.replace(/(^|[^*])\*$/, '$1')
  return t.endsWith('**') ? t.slice(0, -2) : t + '**'
}
function useTypewriter(full: string, on: boolean, onDone: () => void): string {
  const [n, setN] = useState(0)
  useEffect(() => {
    setN(0)
    if (!on) return
    const total = Math.min(5000, Math.max(900, full.length * 14)) // long answers speed up, so nobody waits long
    const step = Math.max(1, Math.ceil(full.length / (total / 30)))
    let i = 0
    const id = setInterval(() => {
      i += step
      while (i < full.length && !/\s/.test(full[i])) i++ // finish the current word
      if (i >= full.length) { clearInterval(id); setN(0); onDone() } else setN(i)
    }, 30)
    return () => clearInterval(id)
  }, [full, on])
  return on ? full.slice(0, n) : full
}

// Where the full text of long files is kept on this device.
const skillsStore = createSkillsStore(createDocStore(), store) // skills stay on this device

function renderAi(text: string): ReactNode {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
      p.length > 4 && p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p)
  const out: ReactNode[] = []
  let items: ReactNode[] = []
  const flush = () => { if (items.length) { out.push(<ul key={`u${out.length}`}>{items}</ul>); items = [] } }
  text.split('\n').forEach((ln, i) => {
    const m = ln.match(/^\s*[-*•]\s+(.*)/)
    if (m) items.push(<li key={i}>{inline(m[1])}</li>)
    else { flush(); if (ln.trim()) out.push(<p key={i}>{inline(ln)}</p>) }
  })
  flush()
  return out
}

function App() {
  const [auth, setAuth] = useState<AuthSession | null>(null)
  const [ready, setReady] = useState(false)
  const [view, setViewState] = useState<View>(() => (routed ? viewFromPath(window.location.pathname) : 'dashboard'))
  const [typingId, setTypingId] = useState<string | null>(null)
  const [studyOpen, setStudyOpen] = useState(false)
  const [sessions, setSessions] = useState<Row[]>([])
  const [active, setActive] = useState<Row | null>(null)
  const [notes, setNotes] = useState<Note[]>([])
  const [title, setTitle] = useState('')
  const [noteText, setNoteText] = useState('')
  const [toasts, setToasts] = useState<{ id: number; kind: ToastKind; text: string }[]>([])
  const toastIdRef = useRef(0)
  // Files and photos waiting above the text box. Each is opened completely as soon as it is picked ('loading' then 'ready'),
  // so by the time you press send there is nothing left to wait for.
  const [attachments, setAttachments] = useState<Attached[]>([])
  const attachRef = useRef<Attached[]>([])
  const removedRef = useRef<Set<string>>(new Set())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [auto, setAuto] = useState(true)
  // Web: JC AI searches the web for every question. Off, it still searches by itself when a question needs current facts.
  const [web, setWebState] = useState(() => { try { return localStorage.getItem('nova.web') === '1' } catch { return false } })
  const webRef = useRef(web)
  const toggleWeb = () => { const next = !webRef.current; webRef.current = next; setWebState(next); try { localStorage.setItem('nova.web', next ? '1' : '0') } catch { /* storage blocked */ }; flash(next ? 'Websearch is on.' : 'websearch is off.') }
  const [showImport, setShowImport] = useState(false)
  const [importText, setImportText] = useState('')
  const [importTitle, setImportTitle] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [watching, setWatching] = useState(false)
  const [shareLabel, setShareLabel] = useState('') // what is being shared, e.g. the window's title
  const [shareWhole, setShareWhole] = useState(false) // the whole screen is shared, so JC AI could read its own window
  const [snip, setSnip] = useState<{ url: string; width: number; height: number } | null>(null)
  const [readBusy, setReadBusy] = useState(false)
  const [readLabel, setReadLabel] = useState('Analyzing the image please wait...')
  const [recovery, setRecovery] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [settings, setSettings] = useState<Settings>(DEFAULTS)
  const settingsRef = useRef<Settings>(DEFAULTS)
  const appliedRef = useRef(false)
  const wakeRef = useRef<any>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const watchRef = useRef<WatchState>(newWatch()) // what the screen watcher remembers between looks
  const snipCanvasRef = useRef<HTMLCanvasElement | null>(null) // the frozen screen while a region is being chosen
  const readBusyRef = useRef(false)
  const recRef = useRef<any>(null)
  const wantRef = useRef(false)
  const activeRef = useRef<Row | null>(null)
  const notesRef = useRef<Note[]>([])
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commitRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRef = useRef('')
  const lastSavedRef = useRef('')
  const lastAiRef = useRef(0)
  const busyRef = useRef(false)
  const pauseRef = useRef(0)
  const learnedRef = useRef(new Set<string>())
  const capStreamRef = useRef<MediaStream | null>(null)
  const capRecRef = useRef<MediaRecorder | null>(null)
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const capMeterRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const capCtxRef = useRef<AudioContext | null>(null)
  const capLevelRef = useRef(0)
  const autoRef = useRef(true)
  const [chatLang, setChatLang] = useState<Lang>(() => loadLang(store))
  const langRef = useRef<Lang>(chatLang)
  const [skills, setSkills] = useState<Skills>(emptySkills()) // what JC AI should know: notes and documents, for this session
  const skillsRef = useRef<Skills>(emptySkills())
  const [skillsOpen, setSkillsOpen] = useState(false)
  const [lastSkills, setLastSkills] = useState<Skills>(emptySkills())
  const [menuOpen, setMenuOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState('')
  const renameDoneRef = useRef(false)
  const notesSessionRef = useRef('') // which session the notes on screen belong to
  const autoNamedRef = useRef<Set<string>>(new Set())
  const micRef = useRef<CloudMic | null>(null)
  const silentRunRef = useRef(0) // how many cloud-mic chunks in a row had no sound
  const levelRef = useRef(0) // loudness of the latest microphone audio (0 to 1)
  const [micLevel, setMicLevel] = useState<number | null>(null) // null when the cloud mic is off
  const sourceRef = useRef<'browser' | 'cloud'>('browser')
  const gotTextRef = useRef(false)
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  function setView(v: View) {
    setViewState(v)
    if (routed && window.location.pathname !== PATHS[v]) window.history.pushState({}, '', PATHS[v])
  }
  useEffect(() => {
    if (!routed) return
    // "/" or an unknown address becomes /dashboard (the #hash and ?query are kept for sign-in and reset links)
    const want = PATHS[viewFromPath(window.location.pathname)]
    if (window.location.pathname !== want) window.history.replaceState({}, '', want + window.location.search + window.location.hash)
    const onPop = () => setViewState(viewFromPath(window.location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (!configured) { setReady(true); return }
    supabase.auth.getSession().then(({ data }) => { setAuth(data.session); setReady(true) })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => { setAuth(s); if (event === 'PASSWORD_RECOVERY') setRecovery(true) })
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!auth) { appliedRef.current = false; stopListening(); stopShare(); stopCapture(); return }
    if (appliedRef.current) return // keep local changes; do not let a slower save overwrite them
    appliedRef.current = true
    const s: Settings = { ...DEFAULTS, ...(auth.user.user_metadata?.settings ?? {}) }
    setSettings(s); settingsRef.current = s; setAuto(s.autoDefault); applyTheme(s.theme)
  }, [auth])
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== 'visible' || !wantRef.current) return
      setError('Recording pauses while JC AI is in the background. Keep JC AI open on screen to record.')
      void requestWake()
      if (sourceRef.current === 'cloud') void micRef.current?.ctx.resume().catch(() => undefined)
      else { try { recRef.current?.start() } catch { /* already running */ } }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  useEffect(() => {
    if (!sharing || !watching) return
    watchRef.current = newWatch()
    const id = setInterval(() => void watchTick(), WATCH.tickMs)
    return () => clearInterval(id)
  }, [sharing, watching])
  useEffect(() => { notesRef.current = notes }, [notes])
  useEffect(() => { autoRef.current = auto }, [auto])
  useEffect(() => { if (auth) void loadSessions() }, [auth])
  useEffect(() => {
    const prev = activeRef.current
    if (prev && prev.id !== active?.id) void learnFrom(prev, notesRef.current)
    setTypingId(null)
    stopListening() // saves any pending words to the session we are leaving
    stopShare()
    stopCapture()
    activeRef.current = active
    lastSavedRef.current = ''
    if (active) void loadNotes(active.id); else setNotes([])
  }, [active])
  useEffect(() => {
    if (!active) return
    const nearBottom = document.body.scrollHeight - (window.scrollY + window.innerHeight) < 450
    if (nearBottom) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [notes.length, interim, active, aiBusy, readBusy])

  // lists that could not load while offline are fetched again when the connection returns
  useEffect(() => {
    if (!auth) return
    const again = () => { void loadSessions(); if (activeRef.current) void loadNotes(activeRef.current.id) }
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [auth])

  const [sessionsReady, setSessionsReady] = useState(false)
  const [notesFor, setNotesFor] = useState('') // the chat whose messages have finished loading
  const askStop = useRef<AbortController | null>(null)
  async function loadSessions() {
    const counted = await supabase.from('sessions').select('*, notes(count)').order('created_at', { ascending: false })
    if (!counted.error) {
      setSessions((counted.data as (Row & { notes?: { count: number }[] })[]).map(({ notes: n, ...rest }) => ({ ...rest, noteCount: n?.[0]?.count })))
      setSessionsReady(true)
      return
    }
    const { data, error } = await supabase.from('sessions').select('*').order('created_at', { ascending: false })
    if (error) setError(error.message); else setSessions(data as Row[])
    setSessionsReady(true)
  }
  async function renameSession(id: string, name: string) {
    const { error } = await supabase.from('sessions').update({ title: name }).eq('id', id)
    if (error) { setError(error.message); return }
    setSessions(list => list.map(x => x.id === id ? { ...x, title: name } : x))
    setActive(a => a && a.id === id ? { ...a, title: name } : a)
  }
  function startRename() { if (!active) return; renameDoneRef.current = false; setRenameDraft(active.title); setRenaming(true) }
  async function commitRename() {
    if (renameDoneRef.current || !active) return
    renameDoneRef.current = true
    setRenaming(false)
    const t = renameDraft.trim()
    if (t && t !== active.title) { autoNamedRef.current.add(active.id); await renameSession(active.id, t) } // a name you chose is never replaced
  }
  // A session still called "Meeting 12/4/2026" is named after what it is about, once there is something to go on.
  useEffect(() => {
    const a = active
    if (!a || !isDefaultTitle(a.title) || autoNamedRef.current.has(a.id) || notesSessionRef.current !== a.id) return
    const t = pickAutoTitle(notes)
    if (!t) return
    autoNamedRef.current.add(a.id)
    void renameSession(a.id, t)
  }, [active?.id, active?.title, notes])
  useEffect(() => { if (!menuOpen) setExportOpen(false) }, [menuOpen])
  // Notifications: green for good news, red for problems, purple for information. Tap one to dismiss it.
  function toast(kind: ToastKind, text: string) {
    if (!text) return
    const id = ++toastIdRef.current
    setToasts(list => nextToasts(list, { id, kind, text }))
    setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), toastMs(kind, text))
  }
  function setError(m: string) { if (m) toast('bad', friendly(m)) }
  function setNotice(m: string) { if (m) toast('info', m) }
  function flash(m: string, kind: ToastKind = 'good') { toast(kind, m) }
  function sessionText(): string {
    if (!active) return ''
    const tag = (k: Note['kind']) => k === 'ai' ? 'JC AI' : k === 'screen' ? 'ON SCREEN' : k === 'transcript' ? 'HEARD' : 'NOTE'
    return `${active.title}\n${new Date(active.created_at).toLocaleString()}\n\n` +
      notes.map(n => `${tag(n.kind)}: ${n.content}`).join('\n\n')
  }
  async function copyText(t: string) {
    try { await navigator.clipboard.writeText(t); flash('Copied to clipboard') } catch { setError('Could not copy to the clipboard.') }
  }
  function downloadBlob(blob: Blob, name: string) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
  }
  async function exportTxt() {
    const { exportFileName } = await loadExporter()
    downloadBlob(new Blob([sessionText()], { type: 'text/plain' }), exportFileName(active?.title ?? 'chat', 'txt'))
    flash('Chat exported')
  }
  // Word and PDF are written right here on the device, so they work offline and need nothing installed.
  async function exportAs(kind: 'docx' | 'pdf' | 'txt') {
    if (!active) return
    setMenuOpen(false)
    if (kind === 'txt') { await exportTxt(); return }
    try {
      const { buildDocx, buildPdf, exportFileName, sessionBlocks } = await loadExporter()
      const pictures = kind === 'pdf' ? await exportPictures(notes) : undefined
      const blocks = sessionBlocks(active.title, new Date(active.created_at).toLocaleString(), notes, pictures)
      const bytes = kind === 'docx' ? buildDocx(blocks) : buildPdf(blocks, active.title)
      downloadBlob(new Blob([bytes as BlobPart], { type: kind === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf' }), exportFileName(active.title, kind))
      flash(kind === 'docx' ? 'Word document saved' : 'PDF saved')
    } catch { setError('Could not make that file. Try the plain text export.') }
  }
  // the pictures behind this chat's image and file notes, shrunk to JPEG so the PDF stays a sensible size
  async function exportPictures(list: Note[]) {
    const out = new Map<string, { data: Uint8Array; w: number; h: number }>()
    for (const n of list) {
      if (n.kind === 'ai' || n.kind === 'transcript' || !(parseImageNote(n.content) || parseFileNote(n.content))) continue
      try {
        const stored = await fileStore.load(String(n.id))
        if (!stored?.blob.type.startsWith('image/')) continue
        const bitmap = await createImageBitmap(stored.blob)
        const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale))
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height) // see-through pictures print on white
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        bitmap.close()
        const jpeg = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.82))
        if (jpeg) out.set(String(n.id), { data: new Uint8Array(await jpeg.arrayBuffer()), w: canvas.width, h: canvas.height })
      } catch { /* a picture that cannot be opened is listed by name only */ }
    }
    return out
  }
  async function answerToWord(text: string) {
    try {
      const { buildDocx, markdownToBlocks } = await loadExporter()
      downloadBlob(new Blob([buildDocx(markdownToBlocks(text)) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'nova-answer.docx')
    } catch { setError('Could not make that file.') }
  }
  async function loadNotes(id: string) {
    const { data, error } = await supabase.from('notes').select('id,content,kind,created_at')
      .eq('session_id', id).order('created_at', { ascending: true })
    if (error) setError(error.message); else { notesRef.current = data as Note[]; notesSessionRef.current = id; setNotes(data as Note[]) }
    setNotesFor(id)
  }
  async function saveSettings(next: Settings) {
    if (next.theme !== settingsRef.current.theme) applyTheme(next.theme)
    setSettings(next); settingsRef.current = next
    const { error } = await supabase.auth.updateUser({ data: { settings: next } })
    if (error) setError(error.message)
  }
  async function deleteAllData() {
    if (!auth || !window.confirm('Delete ALL your chats and notes? This cannot be undone.')) return
    const { error } = await supabase.from('sessions').delete().eq('user_id', auth.user.id)
    if (error) { setError(error.message); return }
    void removeAllCloudFiles()
    setActive(null); setSessions([])
  }
  const [drawer, setDrawer] = useState(false)
  const [first, setFirst] = useState('')
  const [find, setFind] = useState<string | null>(null)
  const firstRef = useRef('')
  const sendOnOpen = useRef('')
  const [pinned, setPinned] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('jc.pinned') || '[]') } catch { return [] } })
  function togglePin(id: string) {
    const next = pinned.includes(id) ? pinned.filter(x => x !== id) : [...pinned, id]
    setPinned(next)
    try { localStorage.setItem('jc.pinned', JSON.stringify(next)) } catch { /* lasts until reload */ }
  }
  async function shareText(text: string) {
    if (!navigator.share) { void copyText(text); return }
    try { await navigator.share({ text }) } catch { /* the person closed the share sheet */ }
  }
  function newChat() { setActive(null); setView('dashboard') }
  async function startChat(text: string) { firstRef.current = text.trim(); await createSession() }
  // a message typed on the start screen is sent once its new chat has opened
  useEffect(() => {
    if (sendOnOpen.current && active?.id === sendOnOpen.current && notesFor === active.id && noteText) { sendOnOpen.current = ''; void sendAll() }
  }, [active?.id, notesFor, noteText])
  useEffect(() => setFind(null), [active?.id])
  useEffect(() => watchBreaks(m => toast('good', `You have been here ${m} minutes. A short break may help.`)), [])
  async function createSession() {
    setError('')
    const name = title.trim() || `Chat ${new Date().toLocaleDateString()}`
    const { data, error } = await supabase.from('sessions').insert({ title: name, mode: 'Meeting' }).select().single() // the only kind of chat; the stored value is kept for the database
    if (data && firstRef.current) { try { localStorage.setItem(draftKey(data.id), firstRef.current) } catch { /* typed again in the chat */ } sendOnOpen.current = data.id; setFirst('') }
    firstRef.current = ''
    if (error) { setError(error.message); return }
    setTitle(''); await loadSessions(); setActive(data as Row); setView('sessions')
  }
  async function deleteSession(id: string) {
    if (!window.confirm('Delete this chat and all its notes?')) return
    const files = await supabase.from('notes').select('id').eq('session_id', id).eq('kind', 'screen')
    const { error } = await supabase.from('sessions').delete().eq('id', id)
    if (error) { setError(error.message); return }
    void removeCloudFiles((files.data ?? []).map(n => String(n.id)))
    if (active?.id === id) setActive(null)
    await loadSessions()
  }
  async function addNote() {
    if (!active || !noteText.trim()) return
    const { error } = await supabase.from('notes').insert({ session_id: active.id, content: noteText.trim() })
    if (error) { setError(sessionGone(error) ? GONE_MESSAGE : error.message); return }
    setNoteText(''); await loadNotes(active.id)
  }

  // The up-arrow: save what you typed (if anything), then have JC AI answer right away.
  async function sendNote() {
    if (!active) return
    const text = noteText.trim()
    if (!text && notesRef.current[notesRef.current.length - 1]?.kind === 'ai') return // already answered, so Enter must not ask again
    if (text) {
      const { error } = await supabase.from('notes').insert({ session_id: active.id, content: text })
      if (error) { setError(sessionGone(error) ? GONE_MESSAGE : error.message); return }
      setNoteText('')
      await loadNotes(active.id)
    }
    if (notesRef.current.length > 0) await askNova()
  }

  async function saveChunk(text: string) {
    const a = activeRef.current
    if (!a || !text.trim()) return
    const { error } = await supabase.from('notes').insert({ session_id: a.id, content: text.trim(), kind: 'transcript' })
    if (error) { if (!sessionGone(error)) setError(error.message) }
    else { await loadNotes(a.id); scheduleAuto() }
  }
  // Android Chrome re-sends the growing sentence many times ("what", "what is", "what is the").
  // We keep only the latest version and save it once, after a short pause.
  function commitPending() {
    if (commitRef.current) clearTimeout(commitRef.current)
    const t = pendingRef.current.trim()
    pendingRef.current = ''
    setInterim('')
    if (!t || t.toLowerCase() === lastSavedRef.current.toLowerCase()) return
    lastSavedRef.current = t
    void saveChunk(t)
  }
  function feed(raw: string) {
    const t = raw.trim()
    if (!t) return
    const p = pendingRef.current
    const a = t.toLowerCase(), b = p.toLowerCase()
    if (p && !(a.startsWith(b) || b.startsWith(a))) commitPending() // a new sentence began
    const cur = pendingRef.current
    pendingRef.current = cur && cur.toLowerCase().startsWith(a) && cur.length >= t.length ? cur : t
    setInterim(pendingRef.current)
    if (commitRef.current) clearTimeout(commitRef.current)
    commitRef.current = setTimeout(commitPending, 1400)
  }
  function scheduleAuto() {
    if (!autoRef.current) return
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      if ((!wantRef.current && !capStreamRef.current) || busyRef.current || Date.now() < pauseRef.current) return
      if (Date.now() - lastAiRef.current < 5000) return
      // Save the free AI quota: only fire when there is something worth answering.
      const list = notesRef.current
      let lastAi = -1
      list.forEach((n, i) => { if (n.kind === 'ai') lastAi = i })
      const heard = list.slice(lastAi + 1).filter(n => n.kind === 'transcript')
      if (!heard.length) return
      // A chunk of speech can hold several sentences, so look at each one.
      const startsLikeQuestion = /^(what|why|how|when|where|who|whom|whose|which|can|could|would|should|will|do|does|did|is|are|was|were|have|has|tell me|describe|explain|walk me|give me|define|compare|difference)\b/
      const isQuestion = heard.some(h => /\?/.test(h.content) ||
        h.content.toLowerCase().split(/[.!\n]+/).some(s => startsLikeQuestion.test(s.trim())))
      if (!isQuestion) return
      void askNova()
    }, 3000)
  }
  function changeLang(l: Lang) { setChatLang(l); langRef.current = l; saveLang(store, l) }
  async function openSkills() { if (!skillsOpen) setLastSkills(await skillsStore.loadLast()); setSkillsOpen(o => !o) }
  async function saveSkills(next: Skills) {
    const a = activeRef.current
    if (!a) return
    const clean = cleanSkills(next)
    await skillsStore.save(a.id, clean) // whole documents, kept on this device
    setSkills(clean); skillsRef.current = clean
    flash(hasSkills(clean) ? 'Skills saved. JC AI will use them.' : 'Skills cleared.')
  }
  useEffect(() => {
    const id = active?.id
    skillsRef.current = emptySkills(); setSkills(emptySkills()); setSkillsOpen(false); setMenuOpen(false); setStudyOpen(false); clearAttachments()
    if (!id) return
    let alive = true
    void skillsStore.load(id).then(v => { if (alive) { skillsRef.current = v; setSkills(v) } })
    return () => { alive = false }
  }, [active?.id])
  // What was said lately, used to pick the parts of your Skills that matter for the next question.
  const recentQuery = () => notesRef.current.filter(n => n.kind !== 'ai').slice(-3).map(n => n.content).join(' ').slice(-1500)
  const skillsFor = (query: string) => skillsContext(skillsRef.current, query)

  function startListening() {
    if (!SR && !cloudMicSupported) return
    setError('')
    wantRef.current = true
    void requestWake()
    let preferCloud = !SR || Boolean(desktop) || langRef.current === 'mixed' // the desktop shell has no live speech service, so go straight to cloud
    try { if (localStorage.getItem('nova.cloudMic') === '1') preferCloud = true } catch { /* storage blocked */ }
    if (preferCloud && cloudMicSupported) { sourceRef.current = 'cloud'; void startCloudMic() } else startBrowserMic()
  }
  // Live speech from the browser. Fast, but many Android browsers and installed PWAs give no text at all.
  function startBrowserMic() {
    if (!SR) { switchToCloud(); return }
    sourceRef.current = 'browser'
    gotTextRef.current = false
    const rec = new SR()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = srLang(langRef.current, settingsRef.current.lang || navigator.language || 'en-US')
    rec.onresult = (e: any) => {
      gotTextRef.current = true
      for (let i = e.resultIndex; i < e.results.length; i++) feed(e.results[i][0].transcript)
    }
    rec.onerror = (e: any) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setError('Microphone permission was blocked. Allow it in your browser settings.')
        stopListening()
      } else if (e.error === 'network' || e.error === 'audio-capture' || e.error === 'language-not-supported') {
        switchToCloud() // live speech is broken on this device: use cloud transcription instead
      }
    }
    rec.onend = () => {
      if (wantRef.current && sourceRef.current === 'browser') { try { rec.start() } catch { /* already restarting */ } }
      else if (sourceRef.current === 'browser') { setListening(false) }
    }
    recRef.current = rec
    try { rec.start(); setListening(true) } catch { switchToCloud(); return }
    // If nothing comes back after a few seconds, the browser is not transcribing. Switch automatically.
    if (watchdogRef.current) clearTimeout(watchdogRef.current)
    watchdogRef.current = setTimeout(() => {
      if (wantRef.current && sourceRef.current === 'browser' && !gotTextRef.current) switchToCloud()
    }, 8000)
  }
  function switchToCloud() {
    if (!wantRef.current || sourceRef.current === 'cloud') return
    if (!cloudMicSupported) { setError('Speech recognition is not working in this browser. Try Chrome.'); stopListening(); return }
    if (watchdogRef.current) clearTimeout(watchdogRef.current)
    const r = recRef.current
    if (r) { r.onend = null; r.onerror = null; r.onresult = null; try { r.abort() } catch { /* not running */ } }
    recRef.current = null
    try { localStorage.setItem('nova.cloudMic', '1') } catch { /* storage blocked */ }
    sourceRef.current = 'cloud'
    setNotice('Live speech was not working on this device, so JC AI switched to cloud transcription. Text appears a few seconds after you speak.')
    setTimeout(() => setNotice(''), 7000)
    void startCloudMic()
  }
  // Cloud microphone: collect raw audio, cut it every few seconds, skip silence, send the rest as a WAV file.
  async function startCloudMic() {
    try {
      // Echo cancellation and noise suppression are OFF on purpose: they treat sound coming out of the phone's own
      // speaker (a Zoom lecture, a call) as echo and remove it, so the mic would hear nothing. Gain control stays on to lift quiet audio.
      silentRunRef.current = 0
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } })
      if (!wantRef.current || sourceRef.current !== 'cloud') { stream.getTracks().forEach(t => t.stop()); return }
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext
      const ctx: AudioContext = new Ctx()
      await ctx.resume().catch(() => undefined)
      const src = ctx.createMediaStreamSource(stream)
      const node = ctx.createScriptProcessor(4096, 1, 1)
      const mute = ctx.createGain()
      mute.gain.value = 0 // the processor must be connected to run, but we must not play the mic back
      const m: CloudMic = { stream, ctx, node, chunks: [], timer: setInterval(() => flushMic(m), MIC_CHUNK_MS), sess: activeRef.current }
      node.onaudioprocess = e => {
        const block = e.inputBuffer.getChannelData(0)
        m.chunks.push(new Float32Array(block))
        let p = 0
        for (let i = 0; i < block.length; i++) { const v = Math.abs(block[i]); if (v > p) p = v }
        levelRef.current = Math.max(p, levelRef.current * 0.8) // rises at once, falls smoothly
      }
      src.connect(node); node.connect(mute); mute.connect(ctx.destination)
      micRef.current = m
      levelRef.current = 0
      setMicLevel(0)
      m.meter = setInterval(() => setMicLevel(levelRef.current), 150) // drives the sound-level bar
      setListening(true)
    } catch (e) {
      wantRef.current = false
      setListening(false)
      releaseWake()
      const denied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')
      setError(denied ? 'Microphone permission was blocked. Allow it in your browser settings.' : 'Could not open the microphone.')
    }
  }
  function flushMic(m: CloudMic) {
    if (!m.chunks.length) return
    const all = joinChunks(m.chunks)
    m.chunks = []
    if (all.length < m.ctx.sampleRate * 1) return // under a second: not worth sending
    if (peakLevel(all) < MIC_MIN_PEAK) { // silence: save the free AI quota
      silentRunRef.current += 1
      if (silentRunRef.current === 3) { // about 24 seconds of nothing: tell the user why this can happen
        setNotice('JC AI is not hearing any sound. To pick up a lecture or call on this phone, play it through the phone speaker (not earphones or Bluetooth) at a high volume.')
        setTimeout(() => setNotice(''), 10000)
      }
      return
    }
    silentRunRef.current = 0
    const wav = encodeWav(downsample(all, m.ctx.sampleRate, 16000), 16000)
    setInterim('Transcribing…')
    void transcribeChunk(wav, m.sess).finally(() => setInterim(''))
  }
  function stopCloudMic() {
    const m = micRef.current
    if (!m) return
    micRef.current = null
    clearInterval(m.timer)
    if (m.meter) clearInterval(m.meter)
    setMicLevel(null)
    try { m.node.disconnect() } catch { /* already disconnected */ }
    flushMic(m) // send the last few words
    m.stream.getTracks().forEach(t => t.stop())
    m.ctx.close().catch(() => undefined)
  }
  function stopListening() {
    wantRef.current = false
    if (timerRef.current) clearTimeout(timerRef.current)
    if (watchdogRef.current) clearTimeout(watchdogRef.current)
    commitPending()
    releaseWake()
    stopCloudMic()
    const r = recRef.current
    if (r) { r.onend = null; try { r.stop() } catch { /* not running */ } }
    recRef.current = null
    setListening(false)
  }
  async function requestWake() {
    if (!settingsRef.current.wake) return
    try { wakeRef.current = await (navigator as any).wakeLock?.request('screen') } catch { /* not allowed */ }
  }
  function releaseWake() {
    try { wakeRef.current?.release() } catch { /* ignore */ }
    wakeRef.current = null
  }
  // Asks the browser (or the Windows app) which screen or window to share.
  // Two calm frames a second are asked for: the screen is only looked at every second or so, so a full-speed video wastes power.
  // The window tab is suggested first, and JC AI's own tab is left out, so it does not end up reading itself.
  async function openShareStream(): Promise<MediaStream | null> {
    const asked = { video: { frameRate: { ideal: 2, max: 5 }, displaySurface: 'window' }, audio: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include' } as MediaStreamConstraints
    try {
      try { return await navigator.mediaDevices.getDisplayMedia(asked) }
      catch (e) {
        if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) throw e
        return await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }) // a browser that dislikes the hints
      }
    } catch { setError('Screen sharing was cancelled or is not available in this browser.'); return null }
  }
  async function useShareStream(stream: MediaStream) {
    const v = document.createElement('video')
    v.muted = true; v.srcObject = stream
    await v.play()
    const track = stream.getVideoTracks()[0]
    streamRef.current = stream; videoRef.current = v
    watchRef.current = newWatch()
    track.addEventListener('ended', () => {
      if (streamRef.current !== stream) return // an older share that was replaced
      stopShare(); setNotice('The shared window was closed.'); setTimeout(() => setNotice(''), 7000)
    })
    const label = (track.label || '').replace(/^(screen|window):\d+:\d+$/i, '').trim()
    const surface = (track.getSettings() as { displaySurface?: string }).displaySurface
    setShareLabel(label)
    setShareWhole(surface === 'monitor' || (!surface && /^(entire )?screen\b/i.test(label))) // the Windows app does not always report the surface
    setSharing(true)
  }
  async function startShare() {
    const stream = await openShareStream()
    if (stream) await useShareStream(stream)
  }
  // Moves to another window without stopping first. If the picker is cancelled, the current share carries on.
  async function switchShare() {
    const stream = await openShareStream()
    if (!stream) return
    const old = streamRef.current
    await useShareStream(stream)
    old?.getTracks().forEach(t => t.stop())
  }
  function stopShare() {
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null; videoRef.current = null
    setSharing(false); setWatching(false); setShareLabel(''); setShareWhole(false)
  }
  // The picture sent to the AI. A bigger, sharper one costs the AI more to read, so the size comes from a Profile.
  function toJpeg(src: CanvasImageSource, w: number, h: number, p: CaptureProfile = { maxW: 1280, quality: 0.7 }): string {
    const k = Math.min(1, p.maxW / w)
    const c = document.createElement('canvas')
    c.width = Math.round(w * k); c.height = Math.round(h * k)
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', p.quality).split(',')[1]
  }
  // A small grey copy of what is on screen. Used to see what changed, and how much fine detail there is.
  function greyLook(src: CanvasImageSource, w: number, h: number): Uint8Array {
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const x = c.getContext('2d', { willReadFrequently: true })!
    x.drawImage(src, 0, 0, w, h)
    return grayOf(x.getImageData(0, 0, w, h).data)
  }
  function jpegFile(b64: string, name: string): File {
    const bin = atob(b64), bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new File([bytes], `${name}.jpg`, { type: 'image/jpeg' })
  }
  // manual = you asked (Read now, the shortcut): sharper picture, and JC AI answers it. Otherwise it is automatic watching:
  // the picture is read quietly and only saved if something new is on screen.
  async function readShared(manual: boolean): Promise<ReadResult> {
    const v = videoRef.current
    if (!v || !v.videoWidth) return 'skipped'
    const p = captureProfile(detailScore(greyLook(v, DETAIL_W, DETAIL_H), DETAIL_W, DETAIL_H), manual)
    const b64 = toJpeg(v, v.videoWidth, v.videoHeight, p)
    if (manual) watchRef.current = { ...watchRef.current, baseline: greyLook(v, THUMB_W, THUMB_H), lastRead: Date.now() } // Watch need not read the same screen again
    return readImage(b64, manual, manual ? jpegFile(b64, 'Screen') : undefined)
  }
  // One look at the screen every second or so. It asks the AI only when the screen has really changed and settled.
  async function watchTick() {
    const v = videoRef.current
    if (!v || !v.videoWidth || readBusyRef.current || Date.now() < pauseRef.current) return
    const now = Date.now()
    const r = decideWatch(watchRef.current, greyLook(v, THUMB_W, THUMB_H), now)
    watchRef.current = r.state
    if (!r.read) return
    const result = await readShared(false)
    watchRef.current = result === 'skipped' ? { ...watchRef.current, baseline: null } : afterRead(watchRef.current, result === 'new')
  }
  // Region snip: the screen is frozen first (before JC AI's own window covers it), then you drag a box around what to read.
  async function snipRegion() {
    if (!streamRef.current) await startShare()
    const v = videoRef.current
    if (!v || !v.videoWidth) { setError('Share a screen or window first, then snip a region.'); return }
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    snipCanvasRef.current = c
    setSnip({ url: c.toDataURL('image/jpeg', 0.9), width: c.width, height: c.height })
    desktop?.focusMain?.() // Windows app: the screen is already frozen, so JC AI can come to the front to be drawn on
  }
  function cancelSnip() { setSnip(null); snipCanvasRef.current = null; desktop?.releaseMain?.() }
  async function finishSnip(rect: { x: number; y: number; w: number; h: number } | null) {
    const full = snipCanvasRef.current
    setSnip(null); snipCanvasRef.current = null
    desktop?.releaseMain?.() // back to the window you were using
    desktop?.showOverlay?.() // and the floating panel shows the answer
    if (!full) return
    const r = rect ?? { x: 0, y: 0, w: full.width, h: full.height } // no box = the whole frozen screen
    const crop = document.createElement('canvas'); crop.width = r.w; crop.height = r.h
    crop.getContext('2d')!.drawImage(full, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h)
    const b64 = toJpeg(crop, r.w, r.h, captureProfile(1, true, Boolean(rect)))
    await readImage(b64, true, jpegFile(b64, rect ? 'Screen region' : 'Screen'))
  }
  // Picking a file or photo attaches it and opens it COMPLETELY right away: the whole file is read, a photo is decoded,
  // a document's text is extracted. The chip shows a spinner meanwhile. Pressing send then only has to send.
  function setAttach(fn: (list: Attached[]) => Attached[]) { attachRef.current = fn(attachRef.current); setAttachments(attachRef.current) }
  function addAttachment(f: File) {
    const kind = fileKind(f.name, f.type)
    const refusal = unsupportedMessage(kind, f.name)
    if (refusal) { setError(refusal); return }
    if (kind === 'audio' && f.size > MAX_AUDIO_BYTES) { setError('That audio file is too long. JC AI can transcribe clips up to about 3 MB, roughly 3 minutes.'); return }
    if (kind !== 'image' && kind !== 'audio' && f.size > MAX_FILE_BYTES) { setError('That file is too large. The limit is 25 MB.'); return }
    if (attachRef.current.length >= MAX_ATTACHMENTS) { setError(`You can attach up to ${MAX_ATTACHMENTS} files at a time.`); return }
    const id = Math.random().toString(36).slice(2)
    setAttach(list => [...list, { id, file: f, kind, status: 'loading' }])
    void prepareAttachment(id, f, kind)
  }
  async function prepareAttachment(id: string, f: File, kind: FileKind) {
    let preview: string | undefined
    const drop = (m: string) => { if (preview) URL.revokeObjectURL(preview); setAttach(list => list.filter(x => x.id !== id)); setError(m) }
    try {
      // The whole file is copied into memory first. A phone can lose access to a picked file, which left the chip empty.
      const file = new File([await f.arrayBuffer()], f.name, { type: f.type })
      let text: string | undefined
      let jpeg: string | undefined
      if (kind === 'image') {
        preview = URL.createObjectURL(file)
        try { const img = new Image(); img.src = preview; await img.decode(); jpeg = toJpeg(img, img.naturalWidth, img.naturalHeight, captureProfile(detailScore(greyLook(img, DETAIL_W, DETAIL_H), DETAIL_W, DETAIL_H), true)) }
        catch { return drop('Could not open that image. If it is a HEIC photo, save it as a JPG first.') }
      } else if (kind !== 'audio') {
        text = (await extractFileText(file, extractPdfText)).trim()
        if (!text) return drop(kind === 'pdf' ? 'This PDF has no selectable text (it may be a scan). Share it as photos or screenshots instead.' : `JC AI found no readable text in ${f.name}.`)
      }
      if (removedRef.current.has(id)) { if (preview) URL.revokeObjectURL(preview); return } // taken off while it was opening
      setAttach(list => list.map(x => x.id === id ? { ...x, file, preview, text, jpeg, status: 'ready' } : x))
    } catch (e) { drop(e instanceof Error ? e.message : `Could not open ${f.name}.`) }
  }
  function removeAttachment(id: string) {
    removedRef.current.add(id)
    attachRef.current.filter(x => x.id === id).forEach(x => x.preview && URL.revokeObjectURL(x.preview))
    setAttach(list => list.filter(x => x.id !== id))
  }
  function clearAttachments() {
    attachRef.current.forEach(x => { removedRef.current.add(x.id); if (x.preview) URL.revokeObjectURL(x.preview) })
    setAttach(() => [])
  }

  // Send: with files attached, your message (if any) is saved first, then each file is added to the chat and JC AI answers it.
  async function sendAll() {
    if (isOffline()) { setError(OFFLINE_TEXT); return } // the message and files stay where they are
    if (!attachRef.current.length) return sendNote()
    if (attachRef.current.some(x => x.status === 'loading')) { setNotice('JC AI is still opening your files. One moment.'); return }
    const a = activeRef.current
    if (!a) return
    const text = noteText.trim()
    const items = attachRef.current
    clearAttachments(); setNoteText('')
    if (text) {
      const { error } = await supabase.from('notes').insert({ session_id: a.id, content: text })
      if (error) { setError(sessionGone(error) ? GONE_MESSAGE : error.message); return }
      await loadNotes(a.id)
      await new Promise(r => setTimeout(r, 60)) // let the new note reach notesRef before the files are read
    }
    // several pictures sent together get one answer
    const pictures = items.filter(x => x.kind === 'image' && x.jpeg)
    const rest = pictures.slice(1, 8)
    for (const p of rest) {
      const { data, error } = await supabase.from('notes').insert({ session_id: a.id, content: `▣ Image shared · ${p.file.name}` }).select('id').single()
      if (error) { setError(error.message); return }
      if (data) await fileStore.save(String(data.id), { blob: p.file, name: p.file.name, type: p.file.type })
    }
    for (const it of items.filter(x => !rest.includes(x))) {
      for (let i = 0; i < 100 && readBusyRef.current; i++) await new Promise(r => setTimeout(r, 300)) // one file at a time
      if (it.kind === 'image' && it.jpeg) await readImage(it.jpeg, true, it.file, rest.map(x => x.jpeg as string))
      else if (it.kind === 'audio') await transcribeChunk(it.file)
      else await readDocument(it.file, it.text)
    }
  }

  // One call to the AI server, returning its text.
  async function postAssist(body: Record<string, unknown>): Promise<string> {
    const { data: s } = await supabase.auth.getSession()
    const r = await assistFetch(body)
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'JC AI loaded the file but could not answer yet. You can still ask about it.')
    return String(j.text ?? '').trim()
  }

  // The full text of long files added on this device, for searching.
  async function bigDocs(): Promise<{ name: string; text: string }[]> {
    const out: { name: string; text: string }[] = []
    for (const n of notesRef.current) {
      if (n.kind !== 'screen') continue
      const f = parseFileNote(n.content)
      if (!f?.preview) continue
      const text = await docStore.load(String(n.id))
      if (text) out.push({ name: f.name, text })
    }
    return out
  }

  // Reads the WHOLE document, saves it in the session (so later questions can use it), then answers it directly.
  // A short file is kept whole inside the session. A long file keeps a preview there and its full text on this device,
  // where later questions search it. The AI reads a file of up to about 120 pages in one go and a longer one in parts.
  async function readDocument(f: File, prepared?: string) {
    const a = activeRef.current
    if (!a || readBusyRef.current) return
    if (f.size > MAX_FILE_BYTES) { setError('That file is too large. The limit is 25 MB.'); return }
    readBusyRef.current = true; setReadBusy(true); setReadLabel('JC AI is opening the file')
    try {
      const raw = (prepared ?? await extractFileText(f, extractPdfText)).trim()
      if (!raw) throw new Error(fileKind(f.name, f.type) === 'pdf' ? 'This PDF has no selectable text (it may be a scan). Share it as a photo or screenshot instead.' : 'JC AI found no readable text in that file.')
      const total = raw.length
      const whole = total <= DB_NOTE_CHARS
      // the conversation so far, taken before the file is added so the file is not sent twice
      const context = notesRef.current.slice(-12).map(n => ({ kind: n.kind, content: n.content }))
      const saved = await supabase.from('notes').insert({ session_id: a.id, content: fileNote(f.name, whole ? raw : raw.slice(0, PREVIEW_CHARS), f.size, !whole), kind: 'screen' }).select('id').single()
      if (saved.error) { if (sessionGone(saved.error)) return; throw new Error(saved.error.message) }
      if (saved.data?.id) await fileStore.save(String(saved.data.id), { blob: f, name: f.name, type: f.type }) // the original, to open as it is
      if (!whole && saved.data?.id) await docStore.save(String(saved.data.id), raw)
      if (activeRef.current?.id === a.id) await loadNotes(a.id)

      const style = settingsRef.current.style
      const notes = [...context, ...buildContext({ prep: '', lang: langRef.current, quick: null, skills: skillsFor(`${f.name} ${raw.slice(0, 800)}`) })]
      let answer: string
      if (total <= FULL_PASS_CHARS) {
        setReadLabel('JC AI is reading the whole file')
        answer = await postAssist({ task: 'file', mode: a.mode, name: f.name, fileText: raw, style, notes })
      } else {
        // a very long file: read it part by part, then answer from what each part said
        const parts = splitForSections(raw, SECTION_CHARS)
        const digests: string[] = []
        for (let i = 0; i < parts.length; i++) {
          setReadLabel(`JC AI is reading part ${i + 1} of ${parts.length}`)
          const d = await postAssist({ task: 'file', mode: a.mode, name: f.name, fileText: parts[i], section: { i: i + 1, n: parts.length } })
          digests.push(`PART ${i + 1} OF ${parts.length}\n${d}`)
        }
        setReadLabel('JC AI is writing the answer')
        answer = await postAssist({ task: 'file', mode: a.mode, name: f.name, fileText: digests.join('\n\n'), digest: true, style, notes })
      }
      if (!answer) throw new Error('JC AI loaded the file but returned no answer. You can still ask about it.')
      const ai = await supabase.from('notes').insert({ session_id: a.id, content: answer, kind: 'ai' }).select('id').single()
      if (ai.error) { if (!sessionGone(ai.error)) throw new Error(ai.error.message) }
      else { if (ai.data?.id) setTypingId(ai.data.id as string); if (activeRef.current?.id === a.id) await loadNotes(a.id) }
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Could not read that file.'
      if (/quota|limit/i.test(m)) pauseRef.current = Date.now() + 10 * 60 * 1000
      setError(m)
    }
    readBusyRef.current = false; setReadBusy(false)
  }
  // answer = true: the user shared this image on purpose, so JC AI answers it directly (like a typed message).
  // answer = false: automatic screen watching, which only notes what is on screen as background.
  async function readImage(b64: string, answer = false, original?: File, more: string[] = []): Promise<ReadResult> {
    const a = activeRef.current
    if (!a || readBusyRef.current) return 'skipped'
    let result: ReadResult = 'failed'
    readBusyRef.current = true; setReadBusy(true); setReadLabel('JC AI is reading the image')
    try {
      const { data: s } = await supabase.auth.getSession()
      const docs = answer ? await bigDocs() : []
      const excerpts = docs.length ? pickExcerpts(recentQuery(), docs) : ''
      const shared = [...notesRef.current.filter(n => n.content.startsWith('[File: ')).map(n => n.content), ...(excerpts ? [excerpts] : [])]
        .map(content => ({ kind: 'file', content }))
      const body = answer
        ? {
            task: 'image', mode: a.mode, image: b64, images: more, style: settingsRef.current.style,
            // the recent conversation, plus background and language, so "solve number 3" or Kiswahili replies are respected
            notes: [...notesRef.current.slice(-12).filter(n => !n.content.startsWith('[File: ')).map(n => ({ kind: n.kind, content: n.content })), ...shared, ...buildContext({ prep: '', lang: langRef.current, quick: null, skills: skillsFor(recentQuery()) })]
          }
        : { mode: a.mode, image: b64 }
      const r = await assistFetch(body)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not read the image')
      const text = String(j.text ?? '').trim()
      if (!text) throw new Error('The AI returned no answer. Try again.')
      if (answer) {
        // a small marker for the image, then JC AI's answer, typed out like any other reply
        const first = await supabase.from('notes').insert({ session_id: a.id, content: imageNote(original?.name ?? ''), kind: 'note' }).select('id').single()
        if (first.error) { if (!sessionGone(first.error)) throw new Error(first.error.message) }
        else {
          if (original && first.data?.id) await fileStore.save(String(first.data.id), { blob: original, name: original.name, type: original.type })
          const { data: saved, error } = await supabase.from('notes').insert({ session_id: a.id, content: text, kind: 'ai' }).select('id').single()
          if (error) { if (!sessionGone(error)) throw new Error(error.message) }
          else { if (saved?.id) setTypingId(saved.id as string); if (activeRef.current?.id === a.id) await loadNotes(a.id); result = 'new' }
        }
      } else {
        // watching: a screen that says the same as the last one is not saved again
        const last = [...notesRef.current].reverse().find(n => n.kind === 'screen' && !parseFileNote(n.content))
        if (last && textSimilarity(text, last.content) >= SAME_SCREEN) result = 'same'
        else {
          const { error } = await supabase.from('notes').insert({ session_id: a.id, content: text, kind: 'screen' })
          if (error) { if (!sessionGone(error)) throw new Error(error.message) }
          else { await loadNotes(a.id); result = 'new' }
        }
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Could not read the image'
      if (/quota|limit/i.test(m)) pauseRef.current = Date.now() + 10 * 60 * 1000
      setError(m)
    }
    readBusyRef.current = false; setReadBusy(false)
    return result
  }
  // Meeting audio (Zoom, Meet, Teams...): capture the shared screen/tab sound, cut it into chunks,
  // skip silent chunks, and have the AI turn each chunk into text.
  async function startCapture() {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      const track = stream.getAudioTracks()[0]
      if (!track) {
        stream.getTracks().forEach(t => t.stop())
        setError('No audio was shared. Pick "Entire screen" (Windows) or a browser tab, and tick "Also share system audio" or "Also share tab audio".')
        return
      }
      const audioStream = new MediaStream([track])
      const ctx = new AudioContext()
      const an = ctx.createAnalyser()
      an.fftSize = 1024
      ctx.createMediaStreamSource(audioStream).connect(an)
      const buf = new Uint8Array(an.fftSize)
      capMeterRef.current = setInterval(() => {
        an.getByteTimeDomainData(buf)
        let max = 0
        for (let i = 0; i < buf.length; i++) max = Math.max(max, Math.abs(buf[i] - 128))
        capLevelRef.current = Math.max(capLevelRef.current, max)
      }, 200)
      capCtxRef.current = ctx
      capStreamRef.current = stream
      track.addEventListener('ended', stopCapture)
      stream.getVideoTracks()[0]?.addEventListener('ended', stopCapture)
      setCapturing(true)
      recordChunk(audioStream)
    } catch { setError('Audio sharing was cancelled.') }
  }
  function recordChunk(audioStream: MediaStream) {
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
    const rec = new MediaRecorder(audioStream, { mimeType: mime })
    const parts: Blob[] = []
    capLevelRef.current = 0
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data) }
    rec.onstop = () => {
      const heardSomething = capLevelRef.current > 6
      if (heardSomething && parts.length) void transcribeChunk(new Blob(parts, { type: mime }))
      if (capStreamRef.current) recordChunk(audioStream)
    }
    rec.start()
    capRecRef.current = rec
    capTimerRef.current = setTimeout(() => { try { rec.stop() } catch { /* already stopped */ } }, (settingsRef.current.chunk || 30) * 1000)
  }
  function stopCapture() {
    const stream = capStreamRef.current
    capStreamRef.current = null
    if (capTimerRef.current) clearTimeout(capTimerRef.current)
    if (capMeterRef.current) clearInterval(capMeterRef.current)
    try { if (capRecRef.current?.state === 'recording') capRecRef.current.stop() } catch { /* ignore */ }
    stream?.getTracks().forEach(t => t.stop())
    capCtxRef.current?.close().catch(() => undefined)
    capCtxRef.current = null
    setCapturing(false)
  }
  async function transcribeChunk(blob: Blob, sess: Row | null = activeRef.current) {
    const a = sess // the session the audio was recorded in, even if the user has since switched
    if (!a) return
    try {
      const b64: string = await new Promise((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
        r.onerror = () => reject(new Error('Could not read the audio'))
        r.readAsDataURL(blob)
      })
      if (!b64 || b64.length > 4000000) return
      const { data: s } = await supabase.auth.getSession()
      const r = await assistFetch({ task: 'transcribe', mode: a.mode, audio: b64, mime: blob.type, lang: langRef.current })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not turn the audio into text')
      const text = String(j.text ?? '').trim()
      if (!text || /^\[?silence\]?\.?$/i.test(text)) return
      const { error } = await supabase.from('notes').insert({ session_id: a.id, content: text, kind: 'transcript' })
      if (error) { if (sessionGone(error)) return; throw new Error(error.message) }
      if (activeRef.current?.id === a.id) { await loadNotes(a.id); scheduleAuto() }
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Audio transcription failed'
      if (/quota|limit/i.test(m)) { stopCapture(); stopListening(); setError(m + ' Recording was stopped.') } else setError(m)
    }
  }
  // After a session, ask the AI for lasting facts about the user and add them to "Learned about you".
  // Load the formatted-answer renderer in the background a moment after the app opens.
  useEffect(() => {
    const t = setTimeout(preloadRich, 2500)
    return () => clearTimeout(t)
  }, [])

  // Quiz or flashcards made from everything in this session.
  async function generateStudy(kind: 'quiz' | 'cards', count: number): Promise<string> {
    const a = activeRef.current
    if (!a) throw new Error('Open a chat first.')
    // for long files, a sample taken evenly from the whole text
    const docs = await bigDocs()
    const samples = docs.map(d => ({ kind: 'screen', content: `[File sample: ${d.name}]\n${sampleEvenly(d.text, Math.floor(40000 / docs.length))}` }))
    const { data: s } = await supabase.auth.getSession()
    const r = await assistFetch({ task: 'study', kind, count, mode: a.mode, notes: [...notesRef.current.map(n => ({ kind: n.kind, content: n.content })), ...samples] })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'Could not make study material. Try again.')
    return String(j.text ?? '')
  }

  async function learnFrom(s: Row, list: Note[], force = false) {
    const cfg = settingsRef.current
    if (!force && (cfg.learn === false || learnedRef.current.has(s.id))) return
    const usable = list.filter(n => n.kind !== 'ai')
    if (usable.length < (force ? 1 : 4)) { if (force) flash('Add a few notes first, then JC AI can learn from them', 'info'); return }
    learnedRef.current.add(s.id)
    try {
      const { data: sess } = await supabase.auth.getSession()
      const r = await assistFetch({ mode: s.mode, learn: true, notes: usable.map(n => ({ kind: n.kind, content: n.content })) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { if (force) setError(j.error || 'Could not learn from this chat'); return }
      let facts: unknown = []
      try { facts = JSON.parse(String(j.text).replace(/^```(?:json)?\s*|```$/g, '').trim()) } catch { return }
      if (!Array.isArray(facts)) return
      const now = settingsRef.current
      const known = [...(now.memories ?? []), ...(now.learned ?? [])].map(x => x.toLowerCase())
      const fresh = (facts as unknown[])
        .filter((f): f is string => typeof f === 'string')
        .map(f => f.trim().slice(0, 300))
        .filter(f => f && !known.includes(f.toLowerCase()))
        .slice(0, 4)
      if (!fresh.length) { if (force) flash('Nothing new to learn yet', 'info'); return }
      await saveSettings({ ...now, learned: [...(now.learned ?? []), ...fresh].slice(-60) })
      flash(`JC AI learned ${fresh.length} new thing${fresh.length > 1 ? 's' : ''} about you`)
    } catch { /* learning is best effort */ }
  }
  // Looks inside every session: your notes, JC AI's replies, text read from screens, and the full text of long files kept on this device.
  async function searchEverything(q: string): Promise<Hit[]> {
    const terms = searchTerms(q)
    if (!terms.length) return []
    const [direct, big] = await Promise.all([
      supabase.from('notes').select('id, session_id, kind, content').or(terms.map(t => `content.ilike.%${t}%`).join(',')).limit(300),
      supabase.from('notes').select('id, session_id').like('content', '[File: %preview only%').limit(60)
    ])
    const cands: Candidate[] = []
    for (const n of (direct.data ?? []) as { id: string; session_id: string; kind: string; content: string }[]) {
      if (parseImageNote(n.content)) continue // a photo has no words to find
      const f = parseFileNote(n.content)
      cands.push({ noteId: String(n.id), sessionId: String(n.session_id), kind: f ? 'file' : n.kind, text: f ? `${f.name}\n${f.body}` : n.content })
    }
    for (const f of (big.data ?? []) as { id: string; session_id: string }[]) {
      const full = await docStore.load(String(f.id)) // a long file's whole text is on this device
      if (full) cands.push(...fileCandidates(String(f.id), String(f.session_id), full))
    }
    return rankHits(q, cands, 30)
  }
  // JC AI answers a question from the passages that were found, and says which session each came from.
  async function askAcrossSessions(q: string, hits: Hit[]): Promise<string> {
    const titles = new Map(sessions.map(s => [s.id, s.title]))
    const ctx = askContext(hits.map(h => ({ ...h, sessionTitle: titles.get(h.sessionId) ?? 'a chat' })))
    try {
      return await requestAi('Meeting', [
        { kind: 'file', content: "PASSAGES FROM THE USER'S OWN CHATS (their notes, JC AI's replies and their files). Answer from these, say which chat each point comes from, and say so plainly if they do not contain the answer.\n\n" + ctx },
        { kind: 'note', content: q }
      ], false)
    } catch (e) { setError(e instanceof Error ? e.message : 'JC AI could not answer that.'); return '' }
  }
  async function requestAi(m: Mode, list: { kind: string; content: string }[], full = false, cancel?: AbortSignal): Promise<string> {
    const { data: s } = await supabase.auth.getSession()
    const r = await assistFetch({ mode: m, notes: list, full, style: settingsRef.current.style, web: !full && webRef.current }, cancel)
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'AI request failed')
    return j.text as string
  }
  async function importMeeting() {
    const lines = importText.replace(/\r/g, '').split('\n').map(l => l.trim())
      .filter(l => l && l !== 'WEBVTT' && !/^\d+$/.test(l) && !/-->/.test(l) && !/^(NOTE|Kind:|Language:)/.test(l))
      .map(l => l.replace(/<[^>]+>/g, ''))
    if (lines.length === 0) { setError('Paste a transcript or choose a file first.'); return }
    setImportBusy(true); setError('')
    try {
      const chunks: string[] = []
      let cur = ''
      for (const l of lines) {
        if (cur && cur.length + l.length > 500) { chunks.push(cur); cur = '' }
        cur += (cur ? '\n' : '') + l
      }
      if (cur) chunks.push(cur)
      const name = importTitle.trim() || `Imported transcript ${new Date().toLocaleDateString()}`
      const { data: sess, error: e1 } = await supabase.from('sessions').insert({ title: name, mode: 'Meeting' }).select().single()
      if (e1) throw new Error(e1.message)
      const id = (sess as Row).id
      const base = Date.now() - (chunks.length + 5) * 1000
      for (let i = 0; i < chunks.length; i += 100) {
        const rows = chunks.slice(i, i + 100).map((c, k) => ({
          session_id: id, content: c, kind: 'transcript', created_at: new Date(base + (i + k) * 1000).toISOString()
        }))
        const { error: e2 } = await supabase.from('notes').insert(rows)
        if (e2) throw new Error(e2.message)
      }
      let summary = ''
      try { summary = await requestAi('Meeting', chunks.map(c => ({ kind: 'transcript', content: c })), true) }
      catch (e) { setError((e instanceof Error ? e.message : 'Summary failed') + ' The transcript was imported; open it and tap Summarize to retry.') }
      if (summary) await supabase.from('notes').insert({ session_id: id, content: summary, kind: 'ai' })
      setImportText(''); setImportTitle(''); setShowImport(false)
      await loadSessions(); setActive(sess as Row)
    } catch (e) { setError(e instanceof Error ? e.message : 'Import failed') }
    setImportBusy(false)
  }
  async function askNova() { await runAsk(null) }
  async function askQuick(key: QuickKey) { await runAsk(key) }
  async function runAsk(quick: QuickKey | null, replaceId?: string) {
    const a = activeRef.current
    if (!a || busyRef.current) return
    busyRef.current = true; lastAiRef.current = Date.now()
    setAiBusy(true); setError('')
    const cancel = new AbortController()
    askStop.current = cancel
    try {
      const base = notesRef.current.filter(n => n.id !== replaceId).map(n => ({ kind: n.kind, content: n.content }))
      const full = false // every ask is answered directly; only importing a meeting writes a summary
      // skills, reply language and quick-reply instructions ride along with the request but are not saved as notes
      // long files added on this device: send the passages that best match the question
      const docs = await bigDocs()
      const query = notesRef.current.filter(n => n.kind === 'transcript' || n.kind === 'note').slice(-2).map(n => n.content).join(' ')
      const excerpts = docs.length ? pickExcerpts(query, docs) : ''
      const list = [...base, ...(excerpts ? [{ kind: 'file', content: excerpts }] : []), ...buildContext({ prep: '', lang: langRef.current, quick, skills: skillsFor(query) })]
      const text = await requestAi(a.mode, list, full, cancel.signal)
      if (cancel.signal.aborted) throw new Error('stopped')
      const { data: saved, error } = await supabase.from('notes').insert({ session_id: a.id, content: text, kind: 'ai' }).select('id').single()
      if (error) { if (!sessionGone(error)) throw new Error(error.message) }
      else {
        void notifyAnswer(text)
        // a regenerated answer replaces the old one, only once the new one is safely saved
        if (replaceId) await supabase.from('notes').delete().eq('id', replaceId)
        if (saved?.id) setTypingId(saved.id as string)
        await loadNotes(a.id)
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : 'AI request failed'
      if (!cancel.signal.aborted) {
        if (/quota|limit/i.test(m)) pauseRef.current = Date.now() + 10 * 60 * 1000
        setError(m)
      }
    }
    busyRef.current = false
    setAiBusy(false)
  }

  const latestAi = [...notes].reverse().find(n => n.kind === 'ai')
  const typingNote = typingId ? notes.find(n => n.id === typingId) : undefined
  const typed = useTypewriter(typingNote?.content ?? '', !!typingNote, () => setTypingId(null))
  // keep the newest line in view while it is being written
  useEffect(() => {
    if (!typingNote) return
    const nearBottom = document.body.scrollHeight - (window.scrollY + window.innerHeight) < 450
    if (nearBottom) endRef.current?.scrollIntoView({ block: 'end' })
  }, [typed])

  // Stop: cancels a request still waiting, or keeps only the part of the answer already shown
  async function stopAnswer() {
    if (aiBusy) { askStop.current?.abort(); return }
    const n = typingNote
    if (!n) return
    const shown = fixPartial(typed).trim()
    setTypingId(null)
    if (!shown) return
    const { error } = await supabase.from('notes').update({ content: shown }).eq('id', n.id)
    if (error) setError(error.message); else if (activeRef.current) await loadNotes(activeRef.current.id)
  }
  useDraft(active?.id, noteText, setNoteText)
  useDropAndPaste(view === 'sessions' && !!active && !skillsOpen && !studyOpen, addAttachment)

  // ---- Live session: the chat feed ----
  const thinkingLabel = 'Thinking...'
  const quickRow = (
    <div className="quick-row">
      {QUICK_KEYS.map(k => <button key={k} disabled={aiBusy} onClick={() => void askQuick(k)}>{QUICK[k].label}</button>)}
    </div>
  )
  const noText = async () => undefined
  // A file in the chat: just the file, by name, type and size. Tap it to open it as it is.
  function renderFileNote(n: Note): ReactNode {
    const f = parseFileNote(n.content)
    if (!f) return null
    const info = [fileTypeLabel(f.name), f.shown].filter(Boolean).join(' · ')
    return <FileBubble id={String(n.id)} name={f.name} info={info} savedText={f.body} loadFullText={() => docStore.load(String(n.id))} />
  }
  // Saves a changed message. "Ask again" also replaces JC AI's earlier reply to it, like editing a message in Claude.
  async function saveEdit(n: Note, text: string, ask: boolean) {
    const a = activeRef.current
    const t = text.trim()
    if (!a || !t) return
    if (t !== n.content.trim()) {
      const { error } = await supabase.from('notes').update({ content: t }).eq('id', n.id)
      if (error) { setError(sessionGone(error) ? GONE_MESSAGE : error.message); return }
    }
    setEditingId(null)
    if (ask) {
      const list = notesRef.current
      const at = list.findIndex(x => x.id === n.id)
      const old: string[] = []
      for (let j = at + 1; j < list.length && list[j].kind === 'ai'; j++) old.push(list[j].id)
      if (old.length) await supabase.from('notes').delete().in('id', old)
    }
    await loadNotes(a.id)
    if (ask) await askNova()
  }
  const renderFeed = (): ReactNode => !active ? null : notesFor !== active.id ? <Skeleton /> : (
    <>
      {notes.length === 0 && !interim && <div className="empty"><Starters onPick={setNoteText} /></div>}
      {notes.filter(n => !find || n.content.toLowerCase().includes(find.toLowerCase())).map(n => n.kind === 'ai' ? (
        <div className="bubble ai" key={n.id}>
          <div className="meta">JC AI</div>{n.id === typingId ? renderAi(fixPartial(typed)) : <RichText text={n.content} fallback={renderAi(n.content)} />}
          {n.id !== typingId && <div className="act-row">
            <button type="button" aria-label="Copy" title="Copy" onClick={() => void copyText(n.content)}><Icon name="copy" /></button>
            <button type="button" aria-label="Share" title="Share" onClick={() => void shareText(n.content)}><Icon name="share" /></button>
            <ReadAloud text={n.content} lang={chatLang} />
            <button type="button" aria-label="Download as Word" title="Download as Word" onClick={() => void answerToWord(n.content)}><Icon name="file" /></button>
            {n.id === latestAi?.id && n.id === notes[notes.length - 1]?.id && <button type="button" aria-label="Regenerate" title="Regenerate" disabled={aiBusy} onClick={() => void runAsk(null, n.id)}><Icon name="refresh" /></button>}
          </div>}
          {n.id === latestAi?.id && n.id !== typingId && quickRow}
        </div>
      ) : n.kind === 'screen' ? (
        <div className={`bubble screen ${parseFileNote(n.content) ? 'file-only' : ''}`} key={n.id}>
          {renderFileNote(n) ?? <><div className="meta">On screen</div>{renderAi(n.content)}</>}
        </div>
      ) : parseImageNote(n.content) ? (
        <div className="bubble note file-only" key={n.id}>
          <FileBubble id={String(n.id)} name={parseImageNote(n.content)!.name} info="Image" image savedText="" loadFullText={noText} />
        </div>
      ) : editingId === n.id ? (
        <div className="bubble note editing" key={n.id}>
          <NoteEditor initial={n.content} canAsk={notes.slice(notes.indexOf(n) + 1).every(x => x.kind === 'ai')} onSave={(t, ask) => void saveEdit(n, t, ask)} onCancel={() => setEditingId(null)} />
        </div>
      ) : (
        <div className={`bubble ${n.kind}`} key={n.id}>
          <div className="meta">{n.kind === 'transcript' ? 'Heard' : 'Your note'}{n.kind === 'note' && <button className="copy icon-only" aria-label="Edit message" title="Edit" onClick={() => setEditingId(n.id)}><Icon name="pencil" size="1.1em" /></button>}</div>{n.content}
        </div>
      ))}
      {interim && <div className="bubble transcript live"><div className="meta">Listening…</div>{interim}</div>}
      {aiBusy && <Thinking label={thinkingLabel} />}
      {readBusy && <Thinking label={readLabel} />}
      <div ref={endRef} className="feed-end" />
    </>
  )
  const meter = micLevel !== null ? (
    <div className="mic-meter" role="status" aria-label="Microphone sound level">
      <div className="mic-meter-bar">
        <div className="mic-meter-fill" style={{ width: Math.min(100, Math.round(micLevel * 400)) + '%' }} />
        <i className="mic-meter-tick" style={{ left: Math.round(MIC_MIN_PEAK * 400) + '%' }} />
      </div>
      <span>{micLevel >= MIC_MIN_PEAK ? 'Hearing sound' : 'No sound yet'}</span>
    </div>
  ) : null

  // ---- Windows desktop shell: shortcuts and the floating overlay ----
  async function noteAndAsk(text: string) {
    const a = activeRef.current
    if (!a || !text.trim()) return
    const { error } = await supabase.from('notes').insert({ session_id: a.id, content: text.trim() })
    if (error) { setError(sessionGone(error) ? GONE_MESSAGE : error.message); return }
    await loadNotes(a.id)
    await new Promise(r => setTimeout(r, 60)) // let the new note reach notesRef before asking
    await askNova()
  }
  const actionRef = useRef<(a: any) => void>(() => undefined)
  actionRef.current = (a: any) => {
    if (a?.type === 'notice') { setNotice(String(a.text || '')); setTimeout(() => setNotice(''), 7000); return }
    if (!activeRef.current) { flash('Open a chat first.', 'bad'); return }
    if (a?.type === 'ask') void askNova()
    else if (a?.type === 'listen') { if (wantRef.current) stopListening(); else startListening() }
    else if (a?.type === 'screen') void (async () => { if (!streamRef.current) await startShare(); await readShared(true) })()
    else if (a?.type === 'snip') void snipRegion()
    else if (a?.type === 'note') void noteAndAsk(String(a.text || ''))
  }
  useEffect(() => {
    if (!desktop?.onAction) return
    return desktop.onAction((a: any) => actionRef.current(a))
  }, [])
  useEffect(() => {
    desktop?.sendOverlayState?.({ text: latestAi?.content ?? '', listening, capturing, busy: aiBusy, title: active?.title ?? '' })
  }, [latestAi?.content, listening, capturing, aiBusy, active?.title])
  const crumb = view === 'dashboard' ? 'Dashboard' : view === 'profile' ? 'Profile' : view === 'settings' ? 'Settings' : active ? 'Chat' : 'Chats'
  const shownName: string = auth?.user.user_metadata?.display_name || ''
  const hr = new Date().getHours()
  const greeting = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'

  if (!ready) return null
  if (!configured) {
    return (
      <div className="auth"><div className="auth-card">
        <h2>Setup needed</h2>
        <p>Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see .env.example), then restart.</p>
      </div></div>
    )
  }
  if (!auth) return <Auth />
  if (recovery) return <ResetPassword onDone={() => setRecovery(false)} />

  return (
    <div className="app shell">
      <Drawer open={drawer} onClose={() => setDrawer(false)} chats={sessions} activeId={view === 'sessions' ? active?.id : undefined} pinned={pinned}
        userName={shownName || auth.user.email || 'Profile'} onNew={newChat} onView={v => { if (v === 'sessions') setActive(null); setView(v) }}
        onOpen={id => { const c = sessions.find(x => x.id === id); if (c) { setActive(c); setView('sessions') } }} />

      <main className="main">
        {!(view === 'sessions' && active) && (
          <header className="topbar">
            <button className="ghost icon-btn menu-open" aria-label="Open menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
            <span className="breadcrumb">{view === 'dashboard' ? 'JC AI' : crumb}</span>
            <button className="ghost icon-btn" aria-label="New chat" onClick={newChat}><Icon name="compose" /></button>
          </header>
        )}
        {snip && <Suspense fallback={null}><SnipOverlay url={snip.url} width={snip.width} height={snip.height} onDone={r => void finishSnip(r)} onCancel={cancelSnip} /></Suspense>}
        <div className="nova-toasts" aria-live="polite">
          {toasts.map(t => (
            <div key={t.id} className={`nova-toast ${t.kind}`} role={t.kind === 'bad' ? 'alert' : 'status'}
              style={{ ['--ms' as string]: `${toastMs(t.kind, t.text)}ms` }} onClick={() => setToasts(list => list.filter(x => x.id !== t.id))}>
              <span className="nova-toast-icon" aria-hidden="true"><Icon name={t.kind === 'good' ? 'check' : t.kind === 'bad' ? 'alert' : 'info'} /></span>
              <span className="nova-toast-text">{t.text}</span>
              <button className="nova-toast-x" aria-label="Dismiss"><Icon name="close" /></button>
              <i className="nova-toast-bar" />
            </div>
          ))}
        </div>

        {view === 'profile' && <Suspense fallback={waiting}><Profile user={auth.user} sessionCount={sessions.length} onDeleteAll={deleteAllData} onSignOut={() => void supabase.auth.signOut()} /></Suspense>}
        {view === 'settings' && <Suspense fallback={waiting}><SettingsPage settings={settings} onChange={saveSettings} name={shownName} email={auth.user.email ?? ''} onSignOut={() => void supabase.auth.signOut()}
          account={<Profile user={auth.user} sessionCount={sessions.length} onDeleteAll={deleteAllData} onSignOut={() => void supabase.auth.signOut()} />} /></Suspense>}

        {view === 'dashboard' && <NewChat hello={`${greeting}${shownName ? `, ${shownName}` : ''}`} text={first} setText={setFirst} onStart={t => void startChat(t)} />}
        {view === 'sessions' && !active && (
          <section className="view">
            <div className="head-row">
              <h2>Your chats</h2>
              <button className="ghost" onClick={() => setShowImport(!showImport)}>{showImport ? 'Close' : <><Icon name="plus" /> Import transcript</>}</button>
            </div>
            {showImport && (
              <div className="import">
                <p className="muted">Zoom on this phone? Import its transcript (.vtt or .txt), or paste text, and JC AI writes the summary.</p>
                <input className="field" placeholder="Title (optional)" value={importTitle} onChange={e => setImportTitle(e.target.value)} />
                <label className="filebtn">Choose transcript file
                  <input type="file" hidden accept=".vtt,.srt,.txt,text/plain,text/vtt"
                    onChange={async e => {
                      const f = e.target.files?.[0]
                      if (f) { setImportText(await f.text()); if (!importTitle) setImportTitle(f.name.replace(/\.[^.]+$/, '')) }
                    }} />
                </label>
                <textarea className="field" rows={6} placeholder="...or paste the transcript here" value={importText} onChange={e => setImportText(e.target.value)} />
                <LoadButton className="start-button" loading={importBusy} disabled={!importText.trim()} onClick={importMeeting}>
                  {importBusy ? 'Importing and summarizing…' : 'Import & summarize'}
                </LoadButton>
              </div>
            )}
            {!sessionsReady ? <Skeleton /> : <SessionList sessions={sessions} onOpen={setActive} onDelete={deleteSession} onRename={renameSession} onSearch={searchEverything} onAsk={askAcrossSessions} />}
          </section>
        )}

        {view === 'sessions' && active && (
          <section className="session">
            <div className="session-head">
              <button className="ghost icon-btn menu-open" onClick={() => setDrawer(true)} aria-label="Open menu"><Icon name="menu" /></button>
              <div className="grow">
                {renaming ? (
                  <input className="field title-edit" autoFocus value={renameDraft} aria-label="Chat name" maxLength={120}
                    onChange={e => setRenameDraft(e.target.value)} onBlur={() => void commitRename()}
                    onKeyDown={e => { if (e.key === 'Enter') void commitRename(); else if (e.key === 'Escape') { renameDoneRef.current = true; setRenaming(false) } }} />
                ) : (
                  <h2><button className="title-btn" onClick={startRename} title="Tap to rename">{active.title}<Icon name="pencil" /></button></h2>
                )}
                <small><span className="status-dot" title="Synced" /> {new Date(active.created_at).toLocaleString()}</small>
              </div>
              <button className="ghost icon-btn" onClick={newChat} aria-label="New chat"><Icon name="compose" /></button>
              <button className="ghost icon-btn menu-btn" onClick={() => setMenuOpen(o => !o)} aria-label="Chat options" aria-expanded={menuOpen}><Icon name="dots" /></button>
              {menuOpen && (
                <>
                  <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
                  <div className="menu-panel" role="menu">
                    <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); togglePin(active.id) }}><Icon name="pin" /> {pinned.includes(active.id) ? 'Unpin' : 'Pin'}</button>
                    <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); void shareText(sessionText()) }}><Icon name="share" /> Share</button>
                    <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); startRename() }}><Icon name="pencil" /> Rename</button>
                    <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); setFind(f => f === null ? '' : null) }}><Icon name="search" /> Find in chat</button>
                    <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); void deleteSession(active.id) }}><Icon name="trash" /> Delete</button>
                    <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); void copyText(sessionText()) }}><Icon name="copy" /> Copy all</button>
                    <button className="menu-item" role="menuitem" aria-expanded={exportOpen} onClick={() => setExportOpen(o => !o)}><Icon name="download" /> Export<Icon name="chevronDown" className="menu-chev" /></button>
                    {exportOpen && (
                      <div className="menu-sub">
                        <button className="menu-item sub" role="menuitem" onClick={() => exportAs('docx')}>Word document (.docx)</button>
                        <button className="menu-item sub" role="menuitem" onClick={() => exportAs('pdf')}>PDF</button>
                        <button className="menu-item sub" role="menuitem" onClick={() => exportAs('txt')}>Plain text (.txt)</button>
                      </div>
                    )}
                    <LoadButton className="menu-item" onClick={async () => { await learnFrom(active, notes, true); setMenuOpen(false) }}><Icon name="sparkles" /> Learn</LoadButton>
                    <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); setStudyOpen(true) }}><Icon name="study" /> Study: quiz &amp; flashcards</button>
                    <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); void openSkills() }}><Icon name="skills" /> Skills{hasSkills(skills) && <span className="menu-on">On</span>}</button>
                    <label className="menu-item menu-row">
                      <span>Language</span>
                      <select className="lang-select" value={chatLang} onChange={e => { changeLang(e.target.value as Lang); setMenuOpen(false) }} aria-label="Language">
                        {LANGS.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
                      </select>
                    </label>
                  </div>
                </>
              )}
            </div>
            {skillsOpen && <Suspense fallback={waiting}><SkillsPanel initial={skills} last={lastSkills} onSave={saveSkills} onClose={() => setSkillsOpen(false)} onMessage={(k, t) => toast(k === 'good' ? 'good' : k === 'bad' ? 'bad' : 'info', t)} /></Suspense>}

            <div className="feed">{find !== null && <input className="field find" autoFocus placeholder="Find in chat" value={find} onChange={e => setFind(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setFind(null) }} />}{renderFeed()}</div>

            {meter}
            {studyOpen && <Suspense fallback={waiting}><Study sessionId={active.id} title={active.title} generate={generateStudy} onClose={() => setStudyOpen(false)} /></Suspense>}
            <Dock
              mode={active.mode}
              listening={listening} auto={auto} capturing={capturing} sharing={sharing} watching={watching}
              readBusy={readBusy} aiBusy={aiBusy} hasNotes={notes.length > 0} unanswered={notes.length > 0 && notes[notes.length - 1].kind !== 'ai'}
              canListen={speechSupported || cloudMicSupported} canShare={canShare}
              pin={latestAi ? renderAi(latestAi.id === typingId ? fixPartial(typed) : latestAi.content) : null}
              noteText={noteText}
              onNoteChange={setNoteText}
              onToggleListen={listening ? stopListening : startListening}
              onToggleAuto={() => setAuto(!auto)}
              web={web}
              onToggleWeb={toggleWeb}
              onSummarize={askNova}
              onToggleShare={sharing ? stopShare : startShare}
              onToggleCapture={capturing ? stopCapture : startCapture}
              onReadNow={() => readShared(true)}
              onSnip={snipRegion}
              onSwitchShare={switchShare}
              shareLabel={shareLabel}
              shareWhole={shareWhole}
              onToggleWatch={() => setWatching(!watching)}
              attachments={attachments.map(x => ({ id: x.id, name: x.file.name, size: x.file.size, image: x.kind === 'image', preview: x.preview, status: x.status }))}
              onRemoveAttachment={removeAttachment}
              onFile={addAttachment}
              onSend={sendAll}
              onStop={aiBusy || typingNote ? () => void stopAnswer() : undefined}
            />
          </section>
        )}

      </main>
    </div>
  )
}

export default App
