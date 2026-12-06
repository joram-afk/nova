import { describe, expect, it } from 'vitest'
import { cleanSkills, createSkillsStore, emptySkills, hasSkills, skillsContext, SKILLS_BUDGET, SKILLS_TEXT_MAX, SKILLS_WHOLE } from './skills'
import type { Skills } from './skills'
import { buildContext } from './prep'

const file = (name: string, text: string, id = name): Skills['files'][number] => ({ id, name, size: text.length, text })
const book = (n: number) => Array.from({ length: n }, (_, i) => `Chapter ${i}. ` + 'ordinary filler sentence about nothing special. '.repeat(40)).join('\n\n')

describe('skills given to the AI', () => {
  it('gives nothing when there are no skills', () => {
    expect(skillsContext(emptySkills(), 'anything')).toBeNull()
    expect(skillsContext({ text: '  ', files: [file('a.txt', '   ')] }, 'x')).toBeNull()
  })
  it('gives short skills whole, every time', () => {
    const c = skillsContext({ text: 'I am a data analyst.', files: [file('cv.pdf', 'Skills: SQL, Python')] }, 'unrelated question')!
    expect(c.content.startsWith('BACKGROUND FROM THE USER')).toBe(true) // the server treats this as context, not as a message
    expect(c.content).toContain('--- Notes from the user ---\nI am a data analyst.')
    expect(c.content).toContain('--- cv.pdf ---\nSkills: SQL, Python')
  })
  it('for long skills, finds the passage that answers the question, from any document', () => {
    const files = [file('textbook.pdf', book(120) + '\n\nThe secret passphrase is turquoise elephant.'), file('cv.docx', 'Worked at Safaricom for three years.')]
    expect(files[0].text.length).toBeGreaterThan(SKILLS_WHOLE)
    const c = skillsContext({ text: '', files }, 'what is the secret passphrase?')!
    expect(c.content).toContain('turquoise elephant')
    expect(c.content).toContain('Safaricom') // the short document is still there
    expect(c.content.length).toBeLessThan(SKILLS_BUDGET + 6000)
  })
  it('when nothing matches, still shows a spread across every document', () => {
    const a = book(120) + ' ENDMARK_A', b = book(120).replace(/Chapter/g, 'Unit') + ' ENDMARK_B'
    const c = skillsContext({ text: '', files: [file('a.txt', a), file('b.txt', b)] }, 'zzzz qqqq')!
    expect(c.content).toContain('samples from across the document')
    expect(c.content).toContain('a.txt'); expect(c.content).toContain('b.txt')
    expect(c.content).toContain('ENDMARK_A'); expect(c.content).toContain('ENDMARK_B') // the end of each document is reached, not only the start
  })
  it('is added to the notes sent to the AI, first', () => {
    const skills = skillsContext({ text: 'hello', files: [] }, 'q')
    const out = buildContext({ prep: '', lang: 'en', quick: null, skills })
    expect(out[0]).toEqual(skills)
    expect(buildContext({ prep: '', lang: 'en', quick: null })).toEqual([])
  })
})

describe('cleaning what was stored', () => {
  it('survives bad data', () => {
    expect(cleanSkills('not json')).toEqual(emptySkills())
    expect(cleanSkills(null)).toEqual(emptySkills())
    expect(cleanSkills({ text: 5, files: 'x' })).toEqual(emptySkills())
    expect(cleanSkills({ text: 'a', files: [{ id: 'x', name: 'n', size: 'oops', text: 't' }, { id: 1 }, null] })).toEqual({ text: 'a', files: [{ id: 'x', name: 'n', size: 0, text: 't' }] })
  })
  it('keeps the typed text within its limit but never cuts a file', () => {
    const big = 'w'.repeat(SKILLS_TEXT_MAX + 500)
    const c = cleanSkills({ text: big, files: [file('book.pdf', big + big)] })
    expect(c.text.length).toBe(SKILLS_TEXT_MAX)
    expect(c.files[0].text.length).toBe((SKILLS_TEXT_MAX + 500) * 2) // a file is kept whole, any size
  })
  it('knows whether there is anything', () => {
    expect(hasSkills(emptySkills())).toBe(false)
    expect(hasSkills({ text: ' ', files: [] })).toBe(false)
    expect(hasSkills({ text: '', files: [file('a', 'b')] })).toBe(true)
  })
})

describe('keeping skills on the device', () => {
  const memoryDocs = () => { const m = new Map<string, string>(); return { save: async (k: string, v: string) => { m.set(k, v) }, load: async (k: string) => m.get(k), m } }
  const legacy = (o: Record<string, string>) => ({ getItem: (k: string) => o[k] ?? null, setItem: () => {} })
  it('saves and loads a whole document, however long', async () => {
    const docs = memoryDocs(); const store = createSkillsStore(docs, null)
    const long = book(400)
    await store.save('s1', { text: 'me', files: [file('big.pdf', long)] })
    const back = await store.load('s1')
    expect(back.files[0].text).toBe(long)
    expect(back.text).toBe('me')
    expect((await store.loadLast()).files[0].name).toBe('big.pdf')
  })
  it('starts from the prep typed in an older version', async () => {
    const store = createSkillsStore(memoryDocs(), legacy({ 'nova.prep.s9': 'My old CV text', 'nova.prep.last': 'Last CV' }))
    expect(await store.load('s9')).toEqual({ text: 'My old CV text', files: [] })
    expect((await store.loadLast()).text).toBe('Last CV')
    expect(await store.load('other')).toEqual(emptySkills())
  })
  it('does not overwrite the last skills with an empty set', async () => {
    const docs = memoryDocs(); const store = createSkillsStore(docs, null)
    await store.save('s1', { text: 'keep me', files: [] })
    await store.save('s2', emptySkills())
    expect((await store.loadLast()).text).toBe('keep me')
  })
})
