import { describe, expect, it } from 'vitest'
import { buildDocx, buildPdf, crc32, exportFileName, markdownToBlocks, parseInline, pdfSafe, sessionBlocks, zipStore } from './exporter'
import { docxText, readZip } from './files'

describe('inline formatting', () => {
  it('finds bold, italic and code', () => {
    expect(parseInline('a **b** c *d* `e`')).toEqual([{ text: 'a ' }, { text: 'b', bold: true }, { text: ' c ' }, { text: 'd', italic: true }, { text: ' ' }, { text: 'e', code: true }])
    expect(parseInline('snake_case and 2*3')).toEqual([{ text: 'snake_case and 2*3' }])
    expect(parseInline('')).toEqual([{ text: '' }])
  })
})

describe('markdown to blocks', () => {
  const blocks = markdownToBlocks('# Big\n\nSome **text**\nsecond line\n\n- one\n  - nested\n1. first\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet x = 1\n```\n---\nend')
  it('reads headings, joined paragraphs, lists, tables, code and rules', () => {
    expect(blocks.map(b => b.type)).toEqual(['heading', 'para', 'item', 'item', 'item', 'para', 'para', 'code', 'rule', 'para'])
    expect(blocks[1]).toMatchObject({ type: 'para', runs: [{ text: 'Some ' }, { text: 'text', bold: true }, { text: ' second line' }] })
    expect(blocks[3]).toMatchObject({ marker: '•', depth: 1 })
    expect(blocks[4]).toMatchObject({ marker: '1.', depth: 0 })
    expect(blocks[5]).toMatchObject({ runs: [{ text: 'a   |   b' }] }) // the |---| line is not shown
    expect(blocks[7]).toEqual({ type: 'code', lines: ['let x = 1'] })
  })
  it('caps heading level at 3', () => { expect(markdownToBlocks('###### deep')[0]).toMatchObject({ level: 3 }) })
})

describe('a session as blocks', () => {
  const blocks = sessionBlocks('My session', 'Meeting · today', [
    { kind: 'note', content: 'Question one\nsecond line' },
    { kind: 'screen', content: '[File: Lecture 4.pdf · 246 kB]\nTHE WHOLE FILE TEXT' },
    { kind: 'note', content: '▣ Image shared · pic.png' },
    { kind: 'ai', content: 'The **answer**' },
    { kind: 'transcript', content: 'Heard words' },
    { kind: 'screen', content: 'Text read from the screen' }
  ])
  const text = JSON.stringify(blocks)
  it('names who said what', () => {
    expect(blocks.filter(b => b.type === 'label').map(b => (b as any).runs[0].text)).toEqual(['You', 'File', 'Image', 'JC AI', 'Heard', 'On screen'])
    expect(blocks[0]).toMatchObject({ type: 'title' })
  })
  it('lists a shared file by name and size, not its whole text', () => {
    expect(text).toContain('Lecture 4.pdf · 246 kB')
    expect(text).not.toContain('THE WHOLE FILE TEXT')
    expect(text).toContain('pic.png')
  })
  it('makes a safe file name', () => {
    expect(exportFileName('a/b:c*?"<>|d', 'pdf')).toBe('a-b-c------d.pdf')
    expect(exportFileName('', 'docx')).toBe('session.docx')
  })
})

describe('Word file', () => {
  const blocks = sessionBlocks('Title & <more>', 'Meeting', [{ kind: 'note', content: 'Hello café — “quoted”' }, { kind: 'ai', content: '## Head\n\n- one\n- two\n\n```\ncode line\n```' }])
  it('is a zip that has the parts Word needs', async () => {
    const bytes = buildDocx(blocks)
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
    const files = await readZip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, () => true)
    expect([...files.keys()].sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/styles.xml'])
  })
  it('keeps every word, escapes special characters and reads back as the same text', async () => {
    const bytes = buildDocx(blocks)
    const files = await readZip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, n => n === 'word/document.xml')
    const xml = files.get('word/document.xml')!
    expect(xml).toContain('Title &amp; &lt;more&gt;')
    const back = docxText(xml)
    for (const w of ['Title & <more>', 'Hello café — “quoted”', 'Head', 'one', 'two', 'code line']) expect(back).toContain(w)
  })
  it('zip checksum is the standard one', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(zipStore([]).length).toBe(22)
  })
})

describe('PDF file', () => {
  it('turns what the standard fonts cannot draw into plain letters', () => {
    expect(pdfSafe('naïve café — “hi” → ok ≥ 3 ✓ 😀 end')).toBe('naïve café — “hi” -> ok >= 3   end') // symbols and emoji are left out
    expect(pdfSafe('日本')).toBe('??')
    expect(pdfSafe('tab\there')).toBe('tab    here')
  })
  const long = sessionBlocks('Long', 'm', Array.from({ length: 80 }, (_, i) => ({ kind: i % 2 ? 'ai' : 'note', content: i % 2 ? '## H\n\n' + 'word '.repeat(300) : 'q' + i })))
  const pdf = buildPdf(long, 'Long (title) \\ test')
  const text = new TextDecoder('latin1').decode(pdf)
  it('is a valid PDF whose cross-reference table points at the real objects', () => {
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
    const start = Number(/startxref\n(\d+)/.exec(text)![1])
    expect(text.slice(start, start + 4)).toBe('xref')
    const size = Number(/xref\n0 (\d+)/.exec(text)![1])
    const entries = [...text.slice(start).matchAll(/(\d{10}) 00000 n /g)].map(m => Number(m[1]))
    expect(entries.length).toBe(size - 1)
    entries.forEach((off, i) => expect(text.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`))
  })
  it('spreads a long session over several pages and numbers them', () => {
    const pages = Number(/\/Count (\d+)/.exec(text)![1])
    expect(pages).toBeGreaterThan(5)
    expect(text).toContain(`(Page 1 of ${pages})`)
    expect(text).toContain(`(Page ${pages} of ${pages})`)
  })
  it('escapes brackets and backslashes in the title', () => { expect(text).toContain('/Title (Long \\(title\\) \\\\ test)') })
  it('copes with an empty session and a word wider than the page', () => {
    expect(buildPdf([], '').length).toBeGreaterThan(200)
    expect(buildPdf([{ type: 'para', runs: [{ text: 'x'.repeat(400) }] }]).length).toBeGreaterThan(200)
  })
})
