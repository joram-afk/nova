// Reading files the user shares: what kind of file it is, and the text inside it.
// Word, PowerPoint, Excel and OpenDocument files are zip archives of XML, so they are opened here
// with the browser's built-in decompression. No extra libraries are needed.

export type FileKind = 'image' | 'pdf' | 'docx' | 'pptx' | 'xlsx' | 'odf' | 'epub' | 'rtf' | 'html' | 'text' | 'audio' | 'video' | 'old-office' | 'unknown'

// A file up to this size is kept whole inside the session. A longer file keeps a preview there, and its full text on this device.
export const DB_NOTE_CHARS = 40000
export const PREVIEW_CHARS = 3000
// A file up to this size is read by the AI in one go. A longer one is read in parts.
export const FULL_PASS_CHARS = 300000
export const SECTION_CHARS = 250000
export const MAX_FILE_BYTES = 25 * 1024 * 1024
export const MAX_AUDIO_BYTES = 3 * 1000 * 1000 // the server accepts about 3 MB of audio

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'heic', 'heif', 'avif'])
const AUDIO = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'weba'])
const VIDEO = new Set(['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', '3gp', 'wmv'])
const OLD_OFFICE = new Set(['doc', 'xls', 'ppt'])
const ODF = new Set(['odt', 'ods', 'odp'])
const HTML = new Set(['html', 'htm', 'xhtml'])
const TEXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'log', 'srt', 'vtt', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'env', 'tex', 'bib', 'rst', 'org',
  'py', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'swift', 'sql', 'sh', 'bat', 'ps1', 'css', 'scss', 'r', 'm', 'ipynb', 'ino'
])

export function fileKind(name: string, type = ''): FileKind {
  const ext = (String(name).split('.').pop() || '').toLowerCase()
  const t = type.toLowerCase()
  if (t.startsWith('image/') || IMAGE.has(ext)) return 'image'
  if (t === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (ext === 'docx') return 'docx'
  if (ext === 'pptx') return 'pptx'
  if (ext === 'xlsx' || ext === 'xlsm') return 'xlsx'
  if (ODF.has(ext)) return 'odf'
  if (ext === 'epub') return 'epub'
  if (ext === 'rtf' || t === 'application/rtf' || t === 'text/rtf') return 'rtf'
  if (OLD_OFFICE.has(ext)) return 'old-office'
  if (t.startsWith('audio/') || AUDIO.has(ext)) return 'audio'
  if ((t.startsWith('video/') || VIDEO.has(ext)) && ext !== 'webm') return 'video'
  if (HTML.has(ext) || t === 'text/html') return 'html'
  if (TEXT.has(ext) || t.startsWith('text/') || t === 'application/json') return 'text'
  return 'unknown'
}

// Old Word and PowerPoint files (.doc .ppt) are read as plain text: the words are kept, tables and layout may not be.
export const approximateNote = (kind: FileKind, name: string): string =>
  kind === 'old-office' && !/\.xls$/i.test(name) ? `${name} is an old Office file, so JC AI read its words only. For tables and layout, save it as .docx or .pptx.` : ''

// What to tell the user when JC AI cannot open a kind of file. Empty means it can.
export function unsupportedMessage(kind: FileKind, name: string): string {
  if (kind === 'old-office' && /\.xls$/i.test(name)) return `JC AI cannot read old Excel files like ${name} without losing the numbers. Save it as .xlsx or CSV and try again.`
  if (kind === 'video') return `JC AI cannot watch video files. Share the audio instead (a short audio clip works), or a screenshot of what you need help with.`
  return ''
}

export function capText(text: string, max = DB_NOTE_CHARS): { text: string; cut: boolean; total: number } {
  const t = String(text || '').trim()
  return t.length > max ? { text: t.slice(0, max), cut: true, total: t.length } : { text: t, cut: false, total: t.length }
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

const tidy = (s: string) => s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

export function stripHtml(html: string): string {
  return tidy(decodeEntities(
    html
      .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|section|article|table)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  ))
}

// True when a string is mostly readable text, so an unknown file type can still be read as text.
export function looksLikeText(s: string): boolean {
  if (!s) return false
  const sample = s.slice(0, 4000)
  let bad = 0
  for (const ch of sample) {
    const c = ch.codePointAt(0) ?? 0
    if (ch === '\uFFFD' || (c < 32 && c !== 9 && c !== 10 && c !== 13)) bad++
  }
  return bad / sample.length < 0.02
}

// ---------- zip archives ----------
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const utf8 = (b: Uint8Array) => new TextDecoder('utf-8').decode(b)

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open that kind of file. Update Chrome and try again.')
  const copy = data.slice()
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

// Reads the entries you ask for out of a zip file and returns their text.
export async function readZip(buffer: ArrayBuffer, want: (name: string) => boolean): Promise<Map<string, string>> {
  const b = new Uint8Array(buffer)
  let eocd = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('This file is damaged or is not the type its name says.')
  const count = u16(b, eocd + 10)
  let p = u32(b, eocd + 16)
  const out = new Map<string, string>()
  for (let n = 0; n < count && u32(b, p) === 0x02014b50; n++) {
    const method = u16(b, p + 10), csize = u32(b, p + 20)
    const nameLen = u16(b, p + 28), extraLen = u16(b, p + 30), commentLen = u16(b, p + 32), local = u32(b, p + 42)
    const name = utf8(b.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (!want(name) || u32(b, local) !== 0x04034b50) continue
    const start = local + 30 + u16(b, local + 26) + u16(b, local + 28)
    const data = b.subarray(start, start + csize)
    if (method !== 0 && method !== 8) throw new Error('This file uses a compression JC AI cannot open.')
    out.set(name, utf8(method === 0 ? data : await inflate(data)))
  }
  return out
}

// ---------- reading the XML inside Office files ----------
export function docxText(xml: string): string {
  return tidy(decodeEntities(
    xml.replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, '\t').replace(/<[^>]+>/g, '')
  ))
}

export function pptxText(slides: { n: number; xml: string }[]): string {
  return slides
    .sort((a, b) => a.n - b.n)
    .map(s => `Slide ${s.n}\n` + tidy(decodeEntities(s.xml.replace(/<\/a:p>/g, '\n').replace(/<[^>]+>/g, ''))))
    .join('\n\n')
}

export function odfText(xml: string): string {
  return tidy(decodeEntities(
    xml.replace(/<text:tab\s*\/>/g, '\t').replace(/<text:line-break\s*\/>/g, '\n')
      .replace(/<\/(text:p|text:h|table:table-row)>/g, '\n').replace(/<\/table:table-cell>/g, '\t').replace(/<[^>]+>/g, '')
  ))
}

const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? ''
const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/[^A-Za-z]/g, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return Math.max(0, n - 1) }

// Excel stores a date as a number of days (42736.0993 is 1 Jan 2017, 02:23). Cells formatted as dates are shown as dates.
const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58])
function isDateFormat(code: string): boolean {
  const c = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '')
  return /[dmyhs]/i.test(c)
}
// The numbers of the cell styles that show a date or a time.
export function dateStyles(styles: string): Set<number> {
  const custom = new Map<number, string>()
  for (const m of styles.matchAll(/<numFmt\b[^>]*>/g)) custom.set(Number(attr(m[0], 'numFmtId')), decodeEntities(attr(m[0], 'formatCode')))
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? ''
  const out = new Set<number>()
  let i = 0
  for (const m of xfs.matchAll(/<xf\b[^>]*>/g)) {
    const id = Number(attr(m[0], 'numFmtId'))
    const code = custom.get(id)
    if (BUILTIN_DATE_FORMATS.has(id) || (code !== undefined && isDateFormat(code))) out.add(i)
    i++
  }
  return out
}
export function excelDate(serial: number, d1904 = false): string {
  let days = Math.floor(serial)
  let secs = Math.round((serial - days) * 86400)
  if (secs >= 86400) { secs -= 86400; days += 1 }
  const time = [Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60].map(n => String(n).padStart(2, '0')).join(':')
  if (!d1904 && serial < 1) return time // a time of day with no date
  if (!d1904 && days < 61) days += 1 // Excel counts a 29 Feb 1900 that never existed
  const date = new Date((d1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)) + days * 86400000).toISOString().slice(0, 10)
  return secs === 0 ? date : `${date} ${time}`
}

// Spreadsheet: each sheet becomes tab-separated rows, with its name above. Every row is read unless a limit is given.
export function xlsxText(files: Map<string, string>, maxRows = Infinity): string {
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
    .map(m => decodeEntities([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')))
  const dates = dateStyles(files.get('xl/styles.xml') ?? '')
  const d1904 = /<workbookPr\b[^>]*date1904="(?:1|true)"/.test(files.get('xl/workbook.xml') ?? '')
  const rels = new Map<string, string>()
  for (const m of (files.get('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/g)) {
    rels.set(attr(m[0], 'Id'), attr(m[0], 'Target').replace(/^\/?(xl\/)?/, 'xl/'))
  }
  const sheets = [...(files.get('xl/workbook.xml') ?? '').matchAll(/<sheet\b[^>]*>/g)].map(m => ({
    name: decodeEntities(attr(m[0], 'name')), path: rels.get(attr(m[0], 'r:id')) ?? ''
  }))
  const paths = sheets.length ? sheets : [...files.keys()].filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort().map((k, i) => ({ name: `Sheet ${i + 1}`, path: k }))
  const out: string[] = []
  for (const sh of paths) {
    const xml = files.get(sh.path)
    if (!xml) continue
    const lines: string[] = []
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = []
      for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = attr(c[1], 't')
        const body = c[2] ?? ''
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? ''
        let val = v
        if (type === 's') val = shared[Number(v)] ?? ''
        else if (type === 'inlineStr') val = decodeEntities([...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''))
        else if (type === 'b') val = v === '1' ? 'TRUE' : 'FALSE'
        else if ((type === '' || type === 'n') && v !== '' && dates.has(Number(attr(c[1], 's'))) && Number.isFinite(Number(v))) val = excelDate(Number(v), d1904)
        else val = decodeEntities(v)
        cells[colIndex(attr(c[1], 'r'))] = val
      }
      const line = Array.from(cells, x => x ?? '').join('\t').replace(/\t+$/, '')
      if (line.trim()) lines.push(line)
      if (lines.length >= maxRows) { lines.push('…'); break }
    }
    out.push(`Sheet: ${sh.name}\n${lines.join('\n')}`)
  }
  return out.join('\n\n')
}

// E-book: the chapters in reading order (from the book's own table of contents), as plain text.
export function epubText(files: Map<string, string>): string {
  const container = files.get('META-INF/container.xml') ?? ''
  const opfPath = /full-path="([^"]+)"/.exec(container)?.[1]
  const opf = (opfPath && files.get(opfPath)) || [...files].find(([n]) => /\.opf$/i.test(n))?.[1] || ''
  const dir = opfPath && opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''
  const hrefs = new Map<string, string>()
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) { const id = /\bid="([^"]+)"/.exec(m[0])?.[1], href = /\bhref="([^"]+)"/.exec(m[0])?.[1]; if (id && href) hrefs.set(id, decodeURIComponent(href.split('#')[0])) }
  const order: string[] = []
  for (const m of opf.matchAll(/<itemref\b[^>]*\bidref="([^"]+)"/g)) { const h = hrefs.get(m[1]); if (h) order.push(dir + h) }
  const pages = order.length ? order : [...files.keys()].filter(n => /\.x?html?$/i.test(n)).sort()
  return pages.map(n => stripHtml(files.get(n) ?? '')).filter(t => t.trim()).join('\n\n')
}

// Rich Text Format: the words, without the formatting codes.
export function rtfText(src: string): string {
  if (!/^\s*\{\\rtf/i.test(src)) return src
  const skip = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'footnote', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'object', 'fldinst'])
  let out = ''
  let depth = 0
  let skipDepth = -1
  let uc = 1 // how many plain characters follow a \u code
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (c === '{') { depth++; i++; if (src[i] === '\\' && src[i + 1] === '*') { if (skipDepth < 0) skipDepth = depth }; continue }
    if (c === '}') { if (skipDepth === depth) skipDepth = -1; depth--; i++; continue }
    if (c === '\\') {
      const next = src[i + 1]
      if (next === "'") { const h = src.slice(i + 2, i + 4); if (skipDepth < 0) out += String.fromCharCode(parseInt(h, 16)); i += 4; continue }
      if (next === '\\' || next === '{' || next === '}') { if (skipDepth < 0) out += next; i += 2; continue }
      if (next === '~') { if (skipDepth < 0) out += ' '; i += 2; continue }
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i, i + 40))
      if (!m) { i += 2; continue }
      const word = m[1], arg = m[2]
      i += m[0].length
      if (skip.has(word) && skipDepth < 0) skipDepth = depth
      if (skipDepth >= 0) continue
      if (word === 'par' || word === 'line' || word === 'row') out += '\n'
      else if (word === 'tab' || word === 'cell') out += '\t'
      else if (word === 'emdash') out += '—'
      else if (word === 'endash') out += '–'
      else if (word === 'bullet') out += '•'
      else if (word === 'lquote') out += '‘'
      else if (word === 'rquote') out += '’'
      else if (word === 'ldblquote') out += '“'
      else if (word === 'rdblquote') out += '”'
      else if (word === 'uc' && arg) uc = Number(arg)
      else if (word === 'u' && arg) { let code = Number(arg); if (code < 0) code += 65536; out += String.fromCharCode(code); for (let k = 0; k < uc && i < n; k++) { if (src[i] === '\\' && src[i + 1] === "'") i += 4; else if (src[i] !== '\\' && src[i] !== '{' && src[i] !== '}') i++ } }
      continue
    }
    if (skipDepth < 0 && c !== '\r' && c !== '\n') out += c
    i++
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

const CP1252: Record<number, string> = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ' }

// Old Word, Excel and PowerPoint files (.doc .xls .ppt) keep their words as plain runs of text inside the file.
// This finds those runs, in the order they appear. The words are kept; tables, layout and pictures are not.
export function legacyOfficeText(bytes: Uint8Array, name = 'doc'): string {
  const ext = (name.split('.').pop() || '').toLowerCase()
  const minRun = ext === 'xls' ? 3 : ext === 'ppt' ? 6 : 24
  const isText = (b: number) => (b >= 0x20 && b <= 0x7e) || (b >= 0xa0 && b <= 0xfc) || b === 0x09 || b === 0x0a || b === 0x0d || b === 0x0b || b === 0x07 // 0xFD-0xFF are filler bytes, not letters
  const runs: { at: number; text: string }[] = []
  const ch = (b: number) => (b === 0x0d || b === 0x0b ? '\n' : b === 0x07 ? '\t' : b >= 0x80 && b < 0xa0 ? (CP1252[b] ?? '') : String.fromCharCode(b))
  const keep = (at: number, text: string) => {
    const t = text.replace(/[ \t]+\n/g, '\n').trim()
    if (t.length < minRun) return
    const letters = (t.match(/[A-Za-z0-9]/g) ?? []).length
    if (letters / t.length < 0.5) return // symbols, codes and binary look-alikes
    if (/^(Root Entry|PowerPoint Document|Current User|Pictures|Summary ?Information|DocumentSummaryInformation|Workbook|Book|WordDocument|[01]Table|CompObj|Normal(\.dotm?)?|Microsoft (Office )?(Word|Excel|PowerPoint)[\w .-]*|Times New Roman|Arial|Calibri|Cambria|Courier New|Symbol|Wingdings|Tahoma|Verdana|Sheet\d+|Default|Title|Subtitle|Body|Click to edit [\w ]+|Master [\w ]+)$/i.test(t)) return // names the file format keeps for itself
    if (minRun >= 24 && t.split(/\s+/).length < 4) return // a lone font or style name
    if (t.length < 120 && /([A-Za-z0-9\u00c0-\u00fc])\1\1/.test(t)) return // the bytes of a picture look like this: aaa bbb 333
    runs.push({ at, text: t })
  }
  // 8-bit text
  let start = -1, buf = ''
  for (let i = 0; i <= bytes.length; i++) {
    const b = i < bytes.length ? bytes[i] : 0
    if (i < bytes.length && isText(b)) { if (start < 0) start = i; buf += ch(b) }
    else { if (start >= 0) keep(start, buf); start = -1; buf = '' }
  }
  // two-byte text (a character, then a zero)
  start = -1; buf = ''
  for (let i = 0; i + 1 <= bytes.length; i += 1) {
    if (i + 1 < bytes.length && bytes[i + 1] === 0 && isText(bytes[i])) {
      if (start < 0) start = i
      buf += ch(bytes[i]); i++
    } else { if (start >= 0) keep(start, buf); start = -1; buf = '' }
  }
  if (start >= 0) keep(start, buf)
  runs.sort((a, b) => a.at - b.at)
  // the same words can appear twice (a copy kept for editing): keep the first
  const seen = new Set<string>()
  const out: string[] = []
  for (const r of runs) { if (r.text.length > 60 && seen.has(r.text)) continue; seen.add(r.text); out.push(r.text) }
  return out.join(ext === 'xls' ? '\n' : '\n\n').replace(/\n{3,}/g, '\n\n').trim()
}

// ---------- the one entry point ----------
// `pdf` reads PDF files (it is passed in because it loads its own reader on demand).
export async function extractFileText(file: File, pdf: (f: File) => Promise<string>): Promise<string> {
  const kind = fileKind(file.name, file.type)
  if (kind === 'pdf') return pdf(file)
  if (kind === 'docx') return docxText((await readZip(await file.arrayBuffer(), n => n === 'word/document.xml')).get('word/document.xml') ?? '')
  if (kind === 'pptx') {
    const z = await readZip(await file.arrayBuffer(), n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    return pptxText([...z].map(([name, xml]) => ({ n: Number(/slide(\d+)\.xml$/.exec(name)?.[1] ?? 0), xml })))
  }
  if (kind === 'xlsx') return xlsxText(await readZip(await file.arrayBuffer(), n => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml' || n === 'xl/styles.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n)))
  if (kind === 'odf') return odfText((await readZip(await file.arrayBuffer(), n => n === 'content.xml')).get('content.xml') ?? '')
  if (kind === 'epub') return epubText(await readZip(await file.arrayBuffer(), n => /\.(x?html?|opf)$/i.test(n) || n === 'META-INF/container.xml'))
  if (kind === 'old-office') return legacyOfficeText(new Uint8Array(await file.arrayBuffer()), file.name)
  const text = await file.text()
  if (kind === 'rtf') return rtfText(text)
  if (kind === 'html') return stripHtml(text)
  if (kind === 'text') return text
  if (looksLikeText(text)) return text // an unknown type that is really text
  throw new Error(`JC AI cannot read ${file.name}. It works with PDF, Word, Excel, PowerPoint, text and code files, images, and short audio clips.`)
}

// ---------- sizes and names the way the phone shows them ----------
// Android and Google Drive count in thousands (246 kB), so the app does too. Counting in 1024s showed 240 KB for the same file.
export function formatBytes(n: number): string {
  const b = Math.max(0, Math.round(Number(n) || 0))
  if (b < 1000) return `${b} B`
  const [v, unit] = b >= 1e9 ? [b / 1e9, 'GB'] : b >= 1e6 ? [b / 1e6, 'MB'] : [b / 1e3, 'kB']
  return `${v >= 100 ? Math.round(v) : v.toFixed(2)} ${unit}`
}

// A short name for the kind of file, shown beside its size.
export function fileTypeLabel(name: string, type = ''): string {
  const ext = (String(name).split('.').pop() || '').toLowerCase()
  const k = fileKind(name, type)
  if (k === 'pdf') return 'PDF'
  if (k === 'docx') return 'Word'
  if (k === 'pptx') return 'PowerPoint'
  if (k === 'xlsx') return 'Excel'
  if (k === 'epub') return 'E-book'
  if (k === 'rtf') return 'Rich text'
  if (k === 'old-office') return ext === 'xls' ? 'Excel (old)' : ext === 'ppt' ? 'PowerPoint (old)' : 'Word (old)'
  if (k === 'odf') return ext === 'ods' ? 'Spreadsheet' : ext === 'odp' ? 'Presentation' : 'Document'
  if (k === 'image') return 'Image'
  if (k === 'audio') return 'Audio'
  if (k === 'html') return 'Web page'
  if (k === 'text') return ext === 'csv' || ext === 'tsv' ? 'Table' : ext === 'txt' || ext === 'md' || ext === 'log' ? 'Text' : ext ? ext.toUpperCase() : 'Text'
  return ext ? ext.toUpperCase() : 'File'
}

// ---------- how a file is stored in a session ----------
// The text is saved as a session note that starts with a header line, so later questions can use it.
// preview = true: only the beginning is in the note; the whole text is kept on the device that added the file.
// `bytes` is the size of the original file, so the file can be shown by name and size without counting letters.
export function fileNote(name: string, text: string, bytes: number, preview: boolean): string {
  const cleanName = name.replace(/[\]\n\r]/g, ' ').slice(0, 120)
  return `[File: ${cleanName} · ${formatBytes(bytes)}${preview ? ' · preview only, full text on this device' : ''}]\n${text}`
}

// `shown` is what the person sees beside the name: the size only. Older notes counted characters; that is never shown.
export function parseFileNote(content: string): { name: string; meta: string; shown: string; body: string; preview: boolean } | null {
  const m = /^\[File: ([^\n]*?)(?: · ([^\]\n]*))?\]\n/.exec(content)
  if (!m) return null
  const meta = m[2] ?? ''
  const shown = meta.split(' · ').filter(x => x && !/characters|preview only/i.test(x)).join(' · ')
  return { name: m[1], meta, shown, body: content.slice(m[0].length), preview: meta.includes('preview only') }
}

// ---------- a photo shared in the chat ----------
// The chat shows the photo itself, not words. The note only marks where it was shared and what it was called.
const IMAGE_MARK = '▣ Image shared'
export function imageNote(name: string): string {
  const clean = name.replace(/[\n\r]/g, ' ').trim().slice(0, 120)
  return clean ? `${IMAGE_MARK} · ${clean}` : IMAGE_MARK
}
export function parseImageNote(content: string): { name: string } | null {
  const m = /^▣ Image shared(?: · (.+))?$/.exec(content.trim())
  return m ? { name: m[1] ?? 'Photo' } : null
}
