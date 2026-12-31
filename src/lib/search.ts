// Searching every session at once: the words you typed are matched against all your notes, replies and files.
import { chunkText, rankChunks, tokenize } from './docsearch'

export interface Candidate { noteId: string; sessionId: string; kind: string; text: string }
export interface Hit extends Candidate { score: number }

// The words worth looking for (no "the", "is"...), longest first, at most `max`.
export function searchTerms(q: string, max = 6): string[] {
  return [...new Set(tokenize(q))].sort((a, b) => b.length - a.length).slice(0, max)
}

// Best matches first. Notes that share no word with the question are dropped.
export function rankHits(query: string, candidates: Candidate[], limit = 20): Hit[] {
  return rankChunks(query, candidates.map(c => c.text)).slice(0, limit).map(r => ({ ...candidates[r.index], score: r.score }))
}

// A long file is searched in pieces, so the match shown is the right paragraph and not the whole book.
export function fileCandidates(noteId: string, sessionId: string, fullText: string, size = 1200): Candidate[] {
  return chunkText(fullText, size).map(text => ({ noteId, sessionId, kind: 'file', text }))
}

// A short stretch of text around the first matching word, with "…" where it was cut.
export function snippet(text: string, terms: string[], len = 200): string {
  // JC AI's replies are Markdown: the marks (## ** ` and list dashes) are dropped so the text reads plainly
  const flat = String(text).replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/(\*\*|__|`+)/g, '').replace(/^\s*[-*+]\s+/gm, '').replace(/\s+/g, ' ').trim()
  if (flat.length <= len) return flat
  const lower = flat.toLowerCase()
  const at = terms.map(t => lower.indexOf(t.toLowerCase())).filter(i => i >= 0).sort((a, b) => a - b)[0] ?? 0
  const start = Math.max(0, Math.min(at - 60, flat.length - len))
  const cut = flat.slice(start, start + len).trim()
  return (start > 0 ? '…' : '') + cut + (start + len < flat.length ? '…' : '')
}

// The text split into plain and matching parts, so the matches can be shown in bold.
export function highlight(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const clean = terms.filter(Boolean)
  if (!clean.length || !text) return [{ text, hit: false }]
  const re = new RegExp('(' + clean.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi')
  return text.split(re).filter(p => p !== '').map(p => ({ text: p, hit: re.test(p) && (re.lastIndex = 0, true) }))
}

// How a hit is named in the results.
export function hitLabel(kind: string, text = ''): string {
  if (kind === 'ai') return 'JC AI'
  if (kind === 'transcript') return 'Heard'
  if (kind === 'screen') return 'On screen'
  if (kind === 'file') return 'File'
  return /^▣ Image shared/.test(text) ? 'Image' : 'You'
}

// The words the AI is given when you ask a question across your sessions.
export function askContext(hits: (Hit & { sessionTitle: string })[], budget = 20000): string {
  let used = 0
  const parts: string[] = []
  for (const h of hits) {
    const piece = `From "${h.sessionTitle}" (${hitLabel(h.kind, h.text)}):\n${h.text.slice(0, 2500)}`
    if (used + piece.length > budget) break
    parts.push(piece); used += piece.length
  }
  return parts.join('\n\n---\n\n')
}
