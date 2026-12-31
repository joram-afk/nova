// Skills: what you want JC AI to know and be good at for your sessions. Your CV, a job description, course notes, a textbook.
// Documents are kept whole on this device, whatever their size. For each question JC AI is given the passages that matter.
import { pickExcerpts, sampleEvenly } from './docsearch'
import { loadLastPrep, loadPrep } from './prep'
import type { ContextNote, Store } from './prep'

export const SKILLS_TEXT_MAX = 30000 // the box you can type or paste into
export const SKILLS_WHOLE = 30000 // while everything together is this short, JC AI gets all of it for every question
export const SKILLS_BUDGET = 24000 // longer than that: this much, picked for the question
const MAX_FILES = 200

export interface SkillFile { id: string; name: string; size: number; text: string }
export interface Skills { text: string; files: SkillFile[] }

export const emptySkills = (): Skills => ({ text: '', files: [] })
export const hasSkills = (s: Skills | null | undefined): boolean => Boolean(s && (s.text.trim() || s.files.length))

// Whatever was stored, as a safe Skills value.
export function cleanSkills(raw: unknown): Skills {
  let v: unknown = raw
  if (typeof raw === 'string') { try { v = JSON.parse(raw) } catch { return emptySkills() } }
  if (!v || typeof v !== 'object') return emptySkills()
  const o = v as { text?: unknown; files?: unknown }
  const files = Array.isArray(o.files) ? o.files.filter((f: any) => f && typeof f.id === 'string' && typeof f.name === 'string' && typeof f.text === 'string')
    .slice(0, MAX_FILES).map((f: any) => ({ id: f.id, name: f.name.slice(0, 160), size: Number(f.size) || 0, text: f.text })) : []
  return { text: typeof o.text === 'string' ? o.text.replace(/\r\n/g, '\n').slice(0, SKILLS_TEXT_MAX) : '', files }
}

const HEADER = 'BACKGROUND FROM THE USER (skills: their CV, job description, notes and documents). Use it to tailor your answers to them. Do not repeat it back unless asked.'

// The note given to the AI with each question. null when there are no skills.
export function skillsContext(s: Skills, query: string): ContextNote | null {
  const docs = [...(s.text.trim() ? [{ name: 'Notes from the user', text: s.text.trim() }] : []), ...s.files.filter(f => f.text.trim()).map(f => ({ name: f.name, text: f.text.trim() }))]
  if (!docs.length) return null
  const total = docs.reduce((n, d) => n + d.text.length, 0)
  if (total <= SKILLS_WHOLE) return { kind: 'note', content: `${HEADER}\n\n` + docs.map(d => `--- ${d.name} ---\n${d.text}`).join('\n\n') }
  // Too long to send every time: a short look at the start of each document, then the passages that match the question.
  const overview = docs.map(d => `--- ${d.name} (a long document; the start) ---\n${d.text.slice(0, 700)}${d.text.length > 700 ? ' …' : ''}`).join('\n\n')
  let picked = pickExcerpts(query, docs, SKILLS_BUDGET)
  if (!picked) { // nothing in the question matches the documents: a spread across each one, so none is left out
    const each = Math.max(1500, Math.floor(SKILLS_BUDGET / docs.length))
    picked = docs.map(d => `FROM "${d.name}" (samples from across the document):\n${sampleEvenly(d.text, each, 5)}`).join('\n\n')
  }
  return { kind: 'note', content: `${HEADER}\n\n${overview}\n\n${picked}` }
}

// ---- keeping them: documents in the device's database (no size limit), the old typed prep read as a starting point ----
export interface DocStoreLike { save(id: string, text: string): Promise<void>; load(id: string): Promise<string | undefined> }

export function createSkillsStore(docs: DocStoreLike, legacy: Store | null) {
  const key = (id: string) => 'skills:' + id
  const fromLegacy = (text: string): Skills => ({ text: text.slice(0, SKILLS_TEXT_MAX), files: [] })
  return {
    async load(sessionId: string): Promise<Skills> {
      const raw = await docs.load(key(sessionId)).catch(() => undefined)
      if (raw) return cleanSkills(raw)
      return fromLegacy(loadPrep(legacy, sessionId))
    },
    async loadLast(): Promise<Skills> {
      const raw = await docs.load(key('last')).catch(() => undefined)
      if (raw) return cleanSkills(raw)
      return fromLegacy(loadLastPrep(legacy))
    },
    async save(sessionId: string, skills: Skills): Promise<void> {
      const clean = cleanSkills(skills)
      const json = JSON.stringify(clean)
      await docs.save(key(sessionId), json)
      if (hasSkills(clean)) await docs.save(key('last'), json)
    }
  }
}
