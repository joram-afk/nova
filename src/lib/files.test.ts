import { describe, expect, it } from 'vitest'
import { capText, decodeEntities, docxText, fileKind, fileNote, dateStyles, excelDate, fileTypeLabel, formatBytes, imageNote, looksLikeText, odfText, parseFileNote, parseImageNote, pptxText, readZip, stripHtml, unsupportedMessage, xlsxText } from './files'

// A small zip builder for the tests: entries can be stored or deflated.
async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data.slice()]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
async function makeZip(files: Record<string, string>, compress: boolean): Promise<ArrayBuffer> {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  const w16 = (v: number) => [v & 255, (v >> 8) & 255]
  const w32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text)
    const data = compress ? await deflate(raw) : raw
    const method = compress ? 8 : 0
    const nm = enc.encode(name)
    const local = new Uint8Array([...w32(0x04034b50), ...w16(20), ...w16(0), ...w16(method), ...w16(0), ...w16(0), ...w32(0), ...w32(data.length), ...w32(raw.length), ...w16(nm.length), ...w16(0), ...nm, ...data])
    central.push(new Uint8Array([...w32(0x02014b50), ...w16(20), ...w16(20), ...w16(0), ...w16(method), ...w16(0), ...w16(0), ...w32(0), ...w32(data.length), ...w32(raw.length), ...w16(nm.length), ...w16(0), ...w16(0), ...w16(0), ...w16(0), ...w32(0), ...w32(offset), ...nm]))
    parts.push(local)
    offset += local.length
  }
  const cd = central.flatMap(c => [...c])
  const end = new Uint8Array([...w32(0x06054b50), ...w16(0), ...w16(0), ...w16(central.length), ...w16(central.length), ...w32(cd.length), ...w32(offset), ...w16(0)])
  return new Uint8Array([...parts.flatMap(p => [...p]), ...cd, ...end]).buffer
}

describe('fileKind', () => {
  it('recognises common files by name or type', () => {
    expect(fileKind('Notes.PDF')).toBe('pdf')
    expect(fileKind('a.docx')).toBe('docx')
    expect(fileKind('deck.pptx')).toBe('pptx')
    expect(fileKind('data.xlsx')).toBe('xlsx')
    expect(fileKind('data.csv')).toBe('text')
    expect(fileKind('main.py')).toBe('text')
    expect(fileKind('page.html')).toBe('html')
    expect(fileKind('photo.jpg')).toBe('image')
    expect(fileKind('x', 'image/png')).toBe('image')
    expect(fileKind('talk.mp3')).toBe('audio')
    expect(fileKind('clip.mp4')).toBe('video')
    expect(fileKind('old.doc')).toBe('old-office')
    expect(fileKind('mystery.xyz')).toBe('unknown')
  })
  it('explains what it cannot open', () => {
    expect(unsupportedMessage('old-office', 'a.doc')).toMatch(/Save it as/)
    expect(unsupportedMessage('video', 'a.mp4')).toMatch(/audio/)
    expect(unsupportedMessage('docx', 'a.docx')).toBe('')
  })
})

describe('text helpers', () => {
  it('decodes entities', () => { expect(decodeEntities('a &amp; b &lt;c&gt; &#65; &#x42;')).toBe('a & b <c> A B') })
  it('strips html and drops scripts', () => {
    expect(stripHtml('<h1>Hi</h1><script>bad()</script><p>One &amp; two</p>')).toBe('Hi\nOne & two')
  })
  it('detects readable text', () => {
    expect(looksLikeText('plain words here')).toBe(true)
    expect(looksLikeText('\u0000\u0001\u0002\u0003 binary')).toBe(false)
    expect(looksLikeText('')).toBe(false)
  })
  it('caps long text', () => {
    expect(capText('abcdef', 4)).toEqual({ text: 'abcd', cut: true, total: 6 })
    expect(capText(' hi ', 10)).toEqual({ text: 'hi', cut: false, total: 2 })
  })
})

describe('office files', () => {
  it('reads word text with paragraphs and tabs', () => {
    const xml = '<w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:p><w:r><w:t>World &amp; co</w:t></w:r><w:tab/><w:r><w:t>x</w:t></w:r></w:p>'
    expect(docxText(xml)).toBe('Hello\nWorld & co\tx')
  })
  it('reads slides in order', () => {
    const out = pptxText([{ n: 2, xml: '<a:p><a:r><a:t>Second</a:t></a:r></a:p>' }, { n: 1, xml: '<a:p><a:r><a:t>First</a:t></a:r></a:p>' }])
    expect(out).toBe('Slide 1\nFirst\n\nSlide 2\nSecond')
  })
  it('reads opendocument text', () => {
    expect(odfText('<text:p>One</text:p><text:p>Two</text:p>')).toBe('One\nTwo')
  })
  it('reads a spreadsheet: shared strings, numbers, gaps and sheet names', () => {
    const files = new Map<string, string>([
      ['xl/workbook.xml', '<workbook><sheets><sheet name="Marks" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>'],
      ['xl/sharedStrings.xml', '<sst><si><t>Name</t></si><si><t>Score</t></si><si><r><t>An</t></r><r><t>a</t></r></si></sst>'],
      ['xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>7.5</v></c><c r="C2" t="b"><v>1</v></c></row></sheetData></worksheet>']
    ])
    expect(xlsxText(files)).toBe('Sheet: Marks\nName\t\tScore\nAna\t7.5\tTRUE')
  })
  it('reads every row of a long sheet by default', () => {
    const rows = Array.from({ length: 5000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`).join('')
    const files = new Map([['xl/worksheets/sheet1.xml', `<sheetData>${rows}</sheetData>`]])
    const lines = xlsxText(files).split('\n')
    expect(lines.length).toBe(5001)
    expect(lines.at(-1)).toBe('4999')
  })
  it('can still be told to stop early', () => {
    const rows = Array.from({ length: 10 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`).join('')
    const files = new Map([['xl/worksheets/sheet1.xml', `<sheetData>${rows}</sheetData>`]])
    const out = xlsxText(files, 3)
    expect(out.split('\n')).toEqual(['Sheet: Sheet 1', '0', '1', '2', '…'])
  })
})

describe('readZip', () => {
  it('reads stored and deflated entries, only the ones asked for', async () => {
    for (const compress of [false, true]) {
      const zip = await makeZip({ 'word/document.xml': '<w:p><w:t>Deflated? ' + compress + '</w:t></w:p>', 'other.bin': 'skip me' }, compress)
      const got = await readZip(zip, n => n === 'word/document.xml')
      expect([...got.keys()]).toEqual(['word/document.xml'])
      expect(docxText(got.get('word/document.xml')!)).toBe('Deflated? ' + compress)
    }
  })
  it('rejects things that are not zip files', async () => {
    await expect(readZip(new TextEncoder().encode('just some text, definitely not a zip').buffer as ArrayBuffer, () => true)).rejects.toThrow(/damaged|not the type/)
  })
})

describe('file notes', () => {
  it('saves a header with the size, and reads it back', () => {
    const note = fileNote('Week 3 notes.pdf', 'Body text', 246000, true)
    expect(note.startsWith('[File: Week 3 notes.pdf · 246 kB · preview only, full text on this device]\n')).toBe(true)
    expect(parseFileNote(note)).toEqual({ name: 'Week 3 notes.pdf', meta: '246 kB · preview only, full text on this device', shown: '246 kB', body: 'Body text', preview: true })
  })
  it('a small file is stored whole', () => {
    const p = parseFileNote(fileNote('a.txt', 'All of it', 54, false))
    expect(p).toEqual({ name: 'a.txt', meta: '54 B', shown: '54 B', body: 'All of it', preview: false })
  })
  it('never shows a character count, even for notes saved by an older version', () => {
    const p = parseFileNote('[File: old.pdf · 12,223 characters]\nText')
    expect(p?.shown).toBe('')
    expect(parseFileNote('[File: old.pdf · 52,000 characters · preview only, full text on this device]\nText')?.shown).toBe('')
  })
  it('ignores ordinary notes', () => {
    expect(parseFileNote('just a note')).toBeNull()
    expect(parseFileNote('[File: x]no newline')).toBeNull()
  })
  it('cleans odd characters out of the name', () => {
    expect(fileNote('a]b\nc.txt', 'x', 1, false).split('\n')[0]).toBe('[File: a b c.txt · 1 B]')
  })
})

describe('sizes', () => {
  it('counts in thousands, like the phone and Google Drive do', () => {
    expect(formatBytes(246000)).toBe('246 kB') // the Lecture 4 PDF: 246 kB on the phone, was shown as 240 KB
    expect(formatBytes(11480)).toBe('11.48 kB')
    expect(formatBytes(7000000)).toBe('7.00 MB')
    expect(formatBytes(54)).toBe('54 B')
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(4450000)).toBe('4.45 MB')
  })
  it('names the kind of file', () => {
    expect(fileTypeLabel('a.pdf')).toBe('PDF')
    expect(fileTypeLabel('a.docx')).toBe('Word')
    expect(fileTypeLabel('a.xlsx')).toBe('Excel')
    expect(fileTypeLabel('a.csv')).toBe('Table')
    expect(fileTypeLabel('a.png')).toBe('Image')
    expect(fileTypeLabel('a.py')).toBe('PY')
  })
})

describe('image notes', () => {
  it('marks a shared photo with its name and reads it back', () => {
    expect(parseImageNote(imageNote('IMG_0001.png'))).toEqual({ name: 'IMG_0001.png' })
  })
  it('still understands the marker older versions saved', () => {
    expect(parseImageNote('▣ Image shared')).toEqual({ name: 'Photo' })
  })
  it('ignores ordinary notes', () => {
    expect(parseImageNote('I shared an image earlier')).toBeNull()
  })
})

describe('spreadsheet dates', () => {
  it('turns Excel day numbers into dates and times', () => {
    expect(excelDate(42736.099305555559)).toBe('2017-01-01 02:23:00') // from the Citi Bike sheet
    expect(excelDate(42736)).toBe('2017-01-01')
    expect(excelDate(0.5)).toBe('12:00:00')
    expect(excelDate(1)).toBe('1900-01-01')
    expect(excelDate(61)).toBe('1900-03-01')
    expect(excelDate(45000.9999999)).toBe('2023-03-16')
    expect(excelDate(0, true)).toBe('1904-01-01')
  })
  it('finds which styles are dates, built in or custom', () => {
    const styles = '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd hh:mm"/><numFmt numFmtId="165" formatCode="#,##0.00&quot; kms&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="2"/></cellXfs></styleSheet>'
    expect([...dateStyles(styles)]).toEqual([1, 2])
  })
  it('shows date cells as dates and leaves ordinary numbers alone', () => {
    const files = new Map([
      ['xl/styles.xml', '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="22"/></cellXfs></styleSheet>'],
      ['xl/worksheets/sheet1.xml', '<sheetData><row r="1"><c r="A1" s="1"><v>42736.099305555559</v></c><c r="B1" s="0"><v>42736.099305555559</v></c><c r="C1"><v>7</v></c></row></sheetData>']
    ])
    expect(xlsxText(files)).toBe('Sheet: Sheet 1\n2017-01-01 02:23:00\t42736.099305555559\t7')
  })
})
