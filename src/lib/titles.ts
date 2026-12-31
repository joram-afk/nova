// Naming a session after what it is about, instead of "Meeting 12/4/2026" every time.

const DEFAULT_TITLE = /^(Meeting|Interview|Chat) \d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/
const IMPORTED_TITLE = /^Imported (meeting|transcript) \d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/

// True for the names the app gives a session when nobody typed one. A name you typed or edited is never replaced.
export function isDefaultTitle(title: string): boolean {
  const t = String(title || '').trim()
  return DEFAULT_TITLE.test(t) || IMPORTED_TITLE.test(t)
}

const FILLER = /^(hey|hi|hello|ok|okay|please|pls|kindly|nova|jc ai|jc|joram|so|well|um|uh|can you|could you|would you|i want you to|i need you to|tell me|help me|explain)\b[\s,:-]*/i

// A short title from the first thing said. Returns null when it is too thin to be a title (a greeting, one word).
export function titleFrom(text: string, max = 48): string | null {
  const first = String(text || '').replace(/\r/g, '').split('\n').map(l => l.trim()).find(Boolean) ?? ''
  let s = first
  for (let i = 0; i < 6; i++) { const next = s.replace(FILLER, ''); if (next === s) break; s = next }
  s = s.replace(/^[\s\W_]+/, '').replace(/\s+/g, ' ')
  const sentence = s.split(/(?<=[.!?])\s/)[0] ?? s
  s = sentence.replace(/[\s.,:;!?-]+$/, '')
  if (s.split(' ').filter(w => w.length > 1).length < 2) return null
  if (s.length > max) {
    const cut = s.slice(0, max)
    s = cut.slice(0, Math.max(cut.lastIndexOf(' '), 20)).replace(/[\s.,:;!?-]+$/, '')
  }
  s = s.replace(/(\s+(?:with|and|or|of|to|in|on|for|a|an|the|by|at|from|that|is|are|as|between|about))+$/i, '').replace(/[\s.,:;!?-]+$/, '')
  if (s.split(' ').filter(w => w.length > 1).length < 2) return null
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// A file's name without its extension, spaces for underscores: "BDSC_1101_Lecture_4.pdf" becomes "BDSC 1101 Lecture 4".
export function titleFromFileName(name: string): string | null {
  const s = String(name || '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return s.length >= 3 ? s.slice(0, 48) : null
}

export interface TitleNote { kind: string; content: string }

// The title a session deserves, from its first real message, or from the first file shared. null: not enough yet.
export function pickAutoTitle(notes: TitleNote[]): string | null {
  for (const n of notes) {
    if (n.kind !== 'note') continue
    if (/^▣ Image shared/.test(n.content)) continue
    const t = titleFrom(n.content)
    if (t) return t
  }
  for (const n of notes) {
    const m = /^\[File: ([^\n]*?)(?: · [^\]\n]*)?\]\n/.exec(n.content)
    if (m) { const t = titleFromFileName(m[1]); if (t) return t }
  }
  return null
}
