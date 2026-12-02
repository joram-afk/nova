// Reading files the user shares: what kind of file it is, and the text inside it.
// Word, PowerPoint, Excel and OpenDocument files are zip archives of XML, so they are opened here
// with the browser's built-in decompression. No extra libraries are needed.

export type FileKind = 'image' | 'pdf' | 'docx' | 'pptx' | 'xlsx' | 'odf' | 'html' | 'text' | 'audio' | 'video' | 'old-office' | 'unknown'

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
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'log', 'srt', 'vtt', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'env', 'rtf', 'tex', 'bib',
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
  if (OLD_OFFICE.has(ext)) return 'old-office'
  if (t.startsWith('audio/') || AUDIO.has(ext)) return 'audio'
  if ((t.startsWith('video/') || VIDEO.has(ext)) && ext !== 'webm') return 'video'
  if (HTML.has(ext) || t === 'text/html') return 'html'
  if (TEXT.has(ext) || t.startsWith('text/') || t === 'application/json') return 'text'
  return 'unknown'
}

// What to tell the user when NOVA cannot open a kind of file. Empty means it can.
export function unsupportedMessage(kind: FileKind, name: string): string {
  if (kind === 'old-office') return `NOVA cannot open old Office files like ${name}. Save it as .docx, .xlsx, .pptx or PDF and try again.`
  if (kind === 'video') return `NOVA cannot watch video files. Share the audio instead (a short audio clip works), or a screenshot of what you need help with.`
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
    if (method !== 0 && method !== 8) throw new Error('This file uses a compression NOVA cannot open.')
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

// Spreadsheet: each sheet becomes tab-separated rows, with its name above. At most 300 rows per sheet.
export function xlsxText(files: Map<string, string>, maxRows = 300): string {
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
    .map(m => decodeEntities([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')))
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
  if (kind === 'xlsx') return xlsxText(await readZip(await file.arrayBuffer(), n => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n)))
  if (kind === 'odf') return odfText((await readZip(await file.arrayBuffer(), n => n === 'content.xml')).get('content.xml') ?? '')
  const text = await file.text()
  if (kind === 'html') return stripHtml(text)
  if (kind === 'text') return text
  if (looksLikeText(text)) return text // an unknown type that is really text
  throw new Error(`NOVA cannot read ${file.name}. It works with PDF, Word, Excel, PowerPoint, text and code files, images, and short audio clips.`)
}

// ---------- how a file is stored in a session ----------
// The text is saved as a session note that starts with a header line, so later questions can use it.
// preview = true: only the beginning is in the note; the whole text is kept on the device that added the file.
export function fileNote(name: string, text: string, total: number, preview: boolean): string {
  const cleanName = name.replace(/[\]\n\r]/g, ' ').slice(0, 120)
  return `[File: ${cleanName} · ${total.toLocaleString('en-US')} characters${preview ? ' · preview only, full text on this device' : ''}]\n${text}`
}

export function parseFileNote(content: string): { name: string; meta: string; body: string; preview: boolean } | null {
  const m = /^\[File: ([^\n]*?)(?: · ([^\]\n]*))?\]\n/.exec(content)
  if (!m) return null
  const meta = m[2] ?? ''
  return { name: m[1], meta, body: content.slice(m[0].length), preview: meta.includes('preview only') }
}
