// Finding the right part of a long file. A question is matched against pieces of the file with a standard
// keyword-ranking method (BM25), so even a whole book can be searched on the phone with no extra service.

const STOP = new Set((
  'a an and are as at be been by can could did do does for from had has have he her his how i if in into is it its just may me my no not of on or our she should so than that the their them then there these they this to was we were what when where which who whom why will with would you your ' +
  'na ya wa kwa ni la za katika kama au pia hii huo hizo yake wake kwamba sana nini gani wapi lini nani kwa nini'
).split(' '))

export function tokenize(s: string): string[] {
  return (String(s).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter(w => !STOP.has(w))
}

// Cut text into pieces of about `size` letters, at paragraph breaks where possible.
export function chunkText(text: string, size = 1800): string[] {
  const out: string[] = []
  let cur = ''
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = '' }
  for (const para of String(text).split(/\n{2,}/)) {
    if (para.length > size) {
      push()
      for (let i = 0; i < para.length; i += size) out.push(para.slice(i, i + size).trim())
      continue
    }
    if (cur.length + para.length + 2 > size) push()
    cur += (cur ? '\n\n' : '') + para
  }
  push()
  return out.filter(Boolean)
}

// Score every piece against the question. Best first. Pieces that share no words with the question are left out.
export function rankChunks(query: string, chunks: string[]): { index: number; score: number }[] {
  const q = [...new Set(tokenize(query))]
  if (!q.length || !chunks.length) return []
  const docs = chunks.map(tokenize)
  const N = docs.length
  const avg = docs.reduce((n, d) => n + d.length, 0) / N || 1
  const df = new Map<string, number>()
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1)
  const k1 = 1.5, b = 0.75
  return docs
    .map((d, index) => {
      const tf = new Map<string, number>()
      for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1)
      let score = 0
      for (const t of q) {
        const f = tf.get(t)
        if (!f) continue
        const n = df.get(t) ?? 0
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5))
        score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / avg))
      }
      return { index, score }
    })
    .filter(s => s.score > 0)
    .sort((a, b2) => b2.score - a.score)
}

// The passages most likely to answer the question, from one or more long files, as one block of text for the AI.
// Returns an empty string when nothing in the files matches the question.
export function pickExcerpts(query: string, docs: { name: string; text: string }[], budget = 24000): string {
  const pool: { doc: number; index: number; total: number; score: number; text: string }[] = []
  docs.forEach((d, di) => {
    const chunks = chunkText(d.text)
    for (const r of rankChunks(query, chunks)) pool.push({ doc: di, index: r.index, total: chunks.length, score: r.score, text: chunks[r.index] })
  })
  pool.sort((a, b) => b.score - a.score)
  const chosen: typeof pool = []
  let used = 0
  for (const p of pool) {
    if (used + p.text.length > budget) continue
    chosen.push(p); used += p.text.length
    if (chosen.length >= 14) break
  }
  if (!chosen.length) return ''
  return docs.map((d, di) => {
    const mine = chosen.filter(c => c.doc === di).sort((a, b) => a.index - b.index)
    if (!mine.length) return ''
    return `FILE EXCERPTS from "${d.name}" (passages picked for the latest question; the file is longer):\n` +
      mine.map(m => `[part ${m.index + 1} of ${m.total}]\n${m.text}`).join('\n\n')
  }).filter(Boolean).join('\n\n')
}

// A sample that covers the whole text: evenly spaced pieces, joined. Used when a long file must be summarised in one go.
export function sampleEvenly(text: string, total = 40000, windows = 8): string {
  if (text.length <= total) return text
  const size = Math.floor(total / windows)
  const step = (text.length - size) / (windows - 1)
  const out: string[] = []
  for (let i = 0; i < windows; i++) out.push(text.slice(Math.round(i * step), Math.round(i * step) + size))
  return out.join('\n[...]\n')
}

// Cut a very long text into parts of about `size` letters, at paragraph breaks where possible, so each part can be read in turn.
export function splitForSections(text: string, size = 250000): string[] {
  const parts: string[] = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(start + size, text.length)
    if (end < text.length) {
      const floor = start + Math.floor(size * 0.7)
      const para = text.lastIndexOf('\n\n', end)
      const line = text.lastIndexOf('\n', end)
      const cut = para >= floor ? para : line >= floor ? line : end
      end = cut > start ? cut : end
    }
    parts.push(text.slice(start, end).trim())
    start = end
  }
  return parts.filter(Boolean)
}
