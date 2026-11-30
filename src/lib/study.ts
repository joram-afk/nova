// Quiz and flashcard helpers: reading what the AI sent back, shuffling, scoring and saving. Pure, so they are easy to test.

export interface QuizQ { q: string; options: string[]; answer: number; why: string }
export interface Card { front: string; back: string }

// The AI should send only a JSON array, but models sometimes add code fences or a sentence around it.
function jsonArray(raw: string): unknown[] {
  const m = String(raw || '').match(/\[[\s\S]*\]/)
  if (!m) return []
  try { const v = JSON.parse(m[0]); return Array.isArray(v) ? v : [] } catch { return [] }
}
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export function parseQuiz(raw: string, max = 20): QuizQ[] {
  const out: QuizQ[] = []
  for (const item of jsonArray(raw)) {
    const o = item as Record<string, unknown>
    const q = str(o?.q)
    const options = Array.isArray(o?.options) ? (o.options as unknown[]).map(str).filter(Boolean) : []
    const answer = Number(o?.answer)
    if (!q || options.length !== 4 || !Number.isInteger(answer) || answer < 0 || answer > 3) continue
    out.push({ q, options, answer, why: str(o?.why) })
    if (out.length >= max) break
  }
  return out
}

export function parseCards(raw: string, max = 30): Card[] {
  const out: Card[] = []
  for (const item of jsonArray(raw)) {
    const o = item as Record<string, unknown>
    const front = str(o?.front), back = str(o?.back)
    if (front && back) out.push({ front, back })
    if (out.length >= max) break
  }
  return out
}

export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

// Shuffle each question's options and keep the right answer pointing at the right option.
export function shuffleQuiz(qs: QuizQ[], rng: () => number = Math.random): QuizQ[] {
  return qs.map(q => {
    const order = shuffle([0, 1, 2, 3], rng)
    return { ...q, options: order.map(i => q.options[i]), answer: order.indexOf(q.answer) }
  })
}

export function scoreQuiz(qs: QuizQ[], picks: (number | null)[]): { right: number; total: number; wrong: QuizQ[] } {
  let right = 0
  const wrong: QuizQ[] = []
  qs.forEach((q, i) => { if (picks[i] === q.answer) right++; else wrong.push(q) })
  return { right, total: qs.length, wrong }
}

// Flashcard queue: "got it" removes the card, "still learning" sends it to the back of the line.
export function nextQueue(queue: number[], gotIt: boolean): number[] {
  if (!queue.length) return queue
  const [head, ...rest] = queue
  return gotIt ? rest : [...rest, head]
}

// ---- saving a generated set on this device, per session ----
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void }
const key = (sessionId: string, kind: 'quiz' | 'cards') => `nova.study.${sessionId}.${kind}`

export function saveStudy(store: Store | null, sessionId: string, kind: 'quiz' | 'cards', data: unknown) {
  try { store?.setItem(key(sessionId, kind), JSON.stringify(data)) } catch { /* storage blocked or full */ }
}
export function loadQuiz(store: Store | null, sessionId: string): QuizQ[] {
  try { return parseQuiz(store?.getItem(key(sessionId, 'quiz')) ?? '') } catch { return [] }
}
export function loadCards(store: Store | null, sessionId: string): Card[] {
  try { return parseCards(store?.getItem(key(sessionId, 'cards')) ?? '') } catch { return [] }
}
