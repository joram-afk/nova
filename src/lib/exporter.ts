// Saving a session as a Word document or a PDF. Both are written here, so no extra package is needed and it works offline.
import { parseFileNote, parseImageNote } from './files'

// ---------- what a session is made of ----------
export interface Run { text: string; bold?: boolean; italic?: boolean; code?: boolean }
export type Block =
  | { type: 'title'; runs: Run[] }
  | { type: 'meta'; runs: Run[] }
  | { type: 'label'; runs: Run[] }
  | { type: 'heading'; level: 1 | 2 | 3; runs: Run[] }
  | { type: 'para'; runs: Run[] }
  | { type: 'item'; runs: Run[]; marker: string; depth: number }
  | { type: 'code'; lines: string[] }
  | { type: 'rule' }
  | { type: 'image'; data: Uint8Array; w: number; h: number } // a JPEG, size in pixels

const plain = (text: string): Run[] => [{ text }]

// **bold**, *italic* and `code` inside one line of text.
export function parseInline(text: string): Run[] {
  const out: Run[] = []
  const re = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\s][^*\n]*\*)/g
  let last = 0
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) out.push({ text: text.slice(last, i) })
    const t = m[0]
    if (t.startsWith('**')) out.push({ text: t.slice(2, -2), bold: true })
    else if (t.startsWith('`')) out.push({ text: t.slice(1, -1), code: true })
    else out.push({ text: t.slice(1, -1), italic: true })
    last = i + t.length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out.length ? out : plain('')
}

// NOVA's answers are Markdown. Headings, lists, tables, code and paragraphs become blocks.
export function markdownToBlocks(md: string): Block[] {
  const blocks: Block[] = []
  const lines = String(md).replace(/\r/g, '').split('\n')
  let para: string[] = []
  const flush = () => { if (para.length) { blocks.push({ type: 'para', runs: parseInline(para.join(' ')) }); para = [] } }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      flush()
      const code: string[] = []
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i])
      blocks.push({ type: 'code', lines: code.length ? code : [''] })
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) { flush(); blocks.push({ type: 'heading', level: Math.min(3, h[1].length) as 1 | 2 | 3, runs: parseInline(h[2].trim()) }); continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); blocks.push({ type: 'rule' }); continue }
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line)
    const num = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line)
    if (bullet) { flush(); blocks.push({ type: 'item', marker: '•', depth: Math.min(3, Math.floor(bullet[1].length / 2)), runs: parseInline(bullet[2]) }); continue }
    if (num) { flush(); blocks.push({ type: 'item', marker: num[2] + '.', depth: Math.min(3, Math.floor(num[1].length / 2)), runs: parseInline(num[3]) }); continue }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush()
      if (/^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-')) continue // the |---|---| line under a table's heading
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
      blocks.push({ type: 'para', runs: parseInline(cells.join('   |   ')) })
      continue
    }
    if (!line.trim()) { flush(); continue }
    para.push(line.replace(/^\s*>\s?/, '').trim())
  }
  flush()
  return blocks
}

export interface ExportNote { kind: string; content: string; id?: string | number }
export type Pictures = Map<string, { data: Uint8Array; w: number; h: number }>

// A whole session: title, when it was, then every note with who said it. Shared files and photos are listed by name,
// not copied in full, so an export stays readable.
export function sessionBlocks(title: string, meta: string, notes: ExportNote[], pictures?: Pictures): Block[] {
  const out: Block[] = [{ type: 'title', runs: plain(title) }, { type: 'meta', runs: plain(meta) }]
  const label = (t: string) => out.push({ type: 'label', runs: plain(t) })
  const picture = (n: ExportNote) => { const p = pictures?.get(String(n.id)); if (p) out.push({ type: 'image', ...p }) }
  for (const n of notes) {
    if (n.kind === 'ai') { label('NOVA'); out.push(...markdownToBlocks(n.content)); continue }
    if (n.kind === 'screen') {
      const f = parseFileNote(n.content)
      if (f) { label('File'); out.push({ type: 'para', runs: plain([f.name, f.shown].filter(Boolean).join(' · ')) }); picture(n); continue }
      label('On screen'); out.push(...markdownToBlocks(n.content)); continue
    }
    if (n.kind === 'transcript') { label('Heard'); out.push({ type: 'para', runs: plain(n.content) }); continue }
    const img = parseImageNote(n.content)
    if (img) { label('Image'); out.push({ type: 'para', runs: plain(img.name) }); picture(n); continue }
    label('You')
    for (const p of n.content.replace(/\r/g, '').split(/\n+/)) if (p.trim()) out.push({ type: 'para', runs: plain(p) })
  }
  return out
}

export const exportFileName = (title: string, ext: string) => `${(title || 'session').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, 80) || 'session'}.${ext}`

// ---------- a zip file with nothing compressed (what a .docx is) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
export function crc32(data: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

export function zipStore(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  const u16 = (v: number) => [v & 255, (v >>> 8) & 255]
  const u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]
  for (const e of entries) {
    const name = enc.encode(e.name), crc = crc32(e.data), size = e.data.length
    const head = Uint8Array.from([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0)])
    parts.push(head, name, e.data)
    central.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name)
    offset += head.length + name.length + size
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0)
  const end = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length), ...u32(cdSize), ...u32(offset), ...u16(0)])
  const all = [...parts, ...central, end]
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of all) { out.set(p, at); at += p.length }
  return out
}

// ---------- Word ----------
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function wRuns(runs: Run[], base = ''): string {
  return runs.filter(r => r.text !== '').map(r => {
    const props = base + (r.bold ? '<w:b/>' : '') + (r.italic ? '<w:i/>' : '') + (r.code ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="19"/>' : '')
    return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(r.text)}</w:t></w:r>`
  }).join('')
}

function wBlock(b: Block): string {
  switch (b.type) {
    case 'title': return `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${wRuns(b.runs)}</w:p>`
    case 'meta': return `<w:p><w:pPr><w:spacing w:after="240"/></w:pPr>${wRuns(b.runs, '<w:color w:val="666666"/><w:sz w:val="20"/>')}</w:p>`
    case 'label': return `<w:p><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="40"/></w:pPr>${wRuns(b.runs, '<w:b/><w:color w:val="1F7A55"/><w:sz w:val="18"/><w:spacing w:val="20"/>')}</w:p>`
    case 'heading': return `<w:p><w:pPr><w:pStyle w:val="Heading${b.level}"/></w:pPr>${wRuns(b.runs)}</w:p>`
    case 'para': return `<w:p>${wRuns(b.runs)}</w:p>`
    case 'item': return `<w:p><w:pPr><w:spacing w:after="60"/><w:ind w:left="${360 * (b.depth + 1)}" w:hanging="280"/></w:pPr><w:r><w:t xml:space="preserve">${esc(b.marker)}</w:t></w:r><w:r><w:tab/></w:r>${wRuns(b.runs)}</w:p>`
    case 'code': return b.lines.map(l => `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="120"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join('')
    case 'image': return '' // pictures go into the PDF only
    case 'rule': return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BBBBBB"/></w:pBdr></w:pPr></w:p>'
  }
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>' +
  [1, 2, 3].map(n => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${240 - n * 40}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${34 - n * 4}"/><w:szCs w:val="${34 - n * 4}"/></w:rPr></w:style>`).join('') + '</w:styles>'

export function buildDocx(blocks: Block[]): Uint8Array {
  const enc = new TextEncoder()
  const body = blocks.map(wBlock).join('')
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`
  const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  const docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
  return zipStore([
    { name: '[Content_Types].xml', data: enc.encode(types) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: 'word/document.xml', data: enc.encode(doc) },
    { name: 'word/styles.xml', data: enc.encode(STYLES) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(docRels) }
  ])
}

// ---------- PDF ----------
// Widths of the standard PDF fonts, in thousandths of the font size, for the characters from space (32) to ~ (126).
const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584]
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584]
const WIN_ANSI: Record<number, number> = { 8364: 0x80, 8218: 0x82, 402: 0x83, 8222: 0x84, 8230: 0x85, 8224: 0x86, 8225: 0x87, 710: 0x88, 8240: 0x89, 352: 0x8a, 8249: 0x8b, 338: 0x8c, 381: 0x8e, 8216: 0x91, 8217: 0x92, 8220: 0x93, 8221: 0x94, 8226: 0x95, 8211: 0x96, 8212: 0x97, 732: 0x98, 8482: 0x99, 353: 0x9a, 8250: 0x9b, 339: 0x9c, 382: 0x9e, 376: 0x9f }
const WIDE: Record<number, number> = { 0x85: 1000, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556, 0x97: 1000, 0x99: 1000, 0x80: 556 }
// What the standard fonts cannot draw is written in plain letters, or left out.
const SWAPS: [RegExp, string][] = [[/→/g, '->'], [/←/g, '<-'], [/≥/g, '>='], [/≤/g, '<='], [/≠/g, '!='], [/≈/g, '~'], [/−/g, '-'], [/[\u2010\u2011\u2012]/g, '-'], [/[\u2009\u200A\u202F\u00A0\u2002\u2003]/g, ' '], [/[\u200B-\u200D\uFE0E\uFE0F\u2060\uFEFF]/g, ''], [/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, ''], [/\t/g, '    ']]

export function pdfSafe(text: string): string {
  let s = String(text)
  for (const [re, to] of SWAPS) s = s.replace(re, to)
  let out = ''
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    out += c >= 32 && c < 127 ? ch : c >= 160 && c <= 255 ? ch : WIN_ANSI[c] ? ch : c < 32 ? '' : '?'
  }
  return out
}
const toByte = (ch: string): number => { const c = ch.codePointAt(0)!; return c < 256 && !(c >= 128 && c < 160) ? c : (WIN_ANSI[c] ?? 63) }

type FontId = 0 | 1 | 2 | 3 // Helvetica, Helvetica-Bold, Courier, Helvetica-Oblique
function charWidth(ch: string, font: FontId): number {
  if (font === 2) return 600
  const b = toByte(ch)
  if (b >= 32 && b <= 126) return (font === 1 ? W_BOLD : W_REG)[b - 32]
  return WIDE[b] ?? (font === 1 ? 611 : 556)
}
const textWidth = (t: string, font: FontId, size: number) => { let w = 0; for (const ch of t) w += charWidth(ch, font); return (w * size) / 1000 }

interface Seg { text: string; font: FontId; size: number; gray: number }
interface Line { segs: Seg[]; x: number; leading: number; before: number; code?: boolean; rule?: boolean; keep?: boolean; image?: { n: number; w: number; h: number } }

const PAGE = { w: 595.28, h: 841.89, margin: 56 }

// Words of a paragraph laid out into lines no wider than `width`.
function wrap(runs: Run[], size: number, width: number, baseFont: FontId, gray: number): Seg[][] {
  const lines: Seg[][] = [[]]
  let used = 0
  const add = (text: string, font: FontId) => {
    const cur = lines[lines.length - 1]
    const last = cur[cur.length - 1]
    if (last && last.font === font && last.gray === gray) last.text += text
    else cur.push({ text, font, size, gray })
  }
  for (const r of runs) {
    const font: FontId = r.code ? 2 : r.bold ? 1 : r.italic ? 3 : baseFont
    for (const tok of pdfSafe(r.text).split(/(\s+)/)) {
      if (!tok) continue
      const space = /^\s+$/.test(tok)
      const w = textWidth(tok, font, size)
      if (space) { if (used > 0) { add(' ', font); used += textWidth(' ', font, size) } continue }
      if (used + w > width && used > 0) {
        const cur = lines[lines.length - 1]
        if (cur.length) cur[cur.length - 1].text = cur[cur.length - 1].text.replace(/ +$/, '')
        lines.push([]); used = 0
      }
      if (w > width) { // a word wider than the page (a long link): break it
        let piece = ''
        for (const ch of tok) {
          if (textWidth(piece + ch, font, size) > width && piece) { add(piece, font); lines.push([]); piece = '' }
          piece += ch
        }
        add(piece, font); used = textWidth(piece, font, size)
        continue
      }
      add(tok, font); used += w
    }
  }
  return lines.filter(l => l.length || lines.length === 1)
}

function layout(blocks: Block[]): Line[] {
  let images = 0
  const width = PAGE.w - PAGE.margin * 2
  const out: Line[] = []
  const push = (segLines: Seg[][], x: number, leading: number, before: number, extra: Partial<Line> = {}) =>
    segLines.forEach((segs, i) => out.push({ segs, x, leading, before: i === 0 ? before : 0, ...extra }))
  for (const b of blocks) {
    if (b.type === 'title') push(wrap(b.runs, 20, width, 1, 0), 0, 26, 0)
    else if (b.type === 'meta') push(wrap(b.runs, 9.5, width, 0, 0.4), 0, 14, 2)
    else if (b.type === 'label') push(wrap(b.runs, 8.5, width, 1, 0.12), 0, 12, 16, { keep: true })
    else if (b.type === 'heading') { const s = [0, 15, 13, 11.5][b.level]; push(wrap(b.runs, s, width, 1, 0), 0, s * 1.35, 9, { keep: true }) }
    else if (b.type === 'para') push(wrap(b.runs, 10.5, width, 0, 0), 0, 14.5, 5)
    else if (b.type === 'item') {
      const x = 4 + b.depth * 16
      const lines = wrap(b.runs, 10.5, width - x - 14, 0, 0)
      // the marker sits on the first line's baseline: an empty-width line carries it, and the text follows on the same row
      lines.forEach((segs, i) => {
        out.push({ segs: i === 0 ? [{ text: pdfSafe(b.marker), font: 0, size: 10.5, gray: 0 }] : [], x, leading: 14.5, before: i === 0 ? 3 : 0 })
        out.push({ segs, x: x + 14, leading: 0, before: 0 })
      })
    } else if (b.type === 'code') {
      const per = Math.max(10, Math.floor(width / (600 * 9 / 1000)) - 2)
      b.lines.forEach((l, li) => {
        const safe = pdfSafe(l)
        for (let i = 0; i === 0 || i < safe.length; i += per) out.push({ segs: [{ text: safe.slice(i, i + per), font: 2, size: 9, gray: 0.1 }], x: 6, leading: 12, before: li === 0 && i === 0 ? 5 : 0, code: true })
      })
    } else if (b.type === 'image') {
      const scale = Math.min(width / b.w, 340 / b.h, 1)
      out.push({ segs: [], x: 0, leading: b.h * scale, before: 6, image: { n: images++, w: b.w * scale, h: b.h * scale } })
    } else out.push({ segs: [], x: 0, leading: 8, before: 6, rule: true })
  }
  return out
}

const num = (n: number) => (Math.round(n * 100) / 100).toString()
const pdfStr = (t: string) => '(' + [...t].map(ch => { const b = toByte(ch); return b === 40 || b === 41 || b === 92 ? '\\' + String.fromCharCode(b) : b < 32 || b > 126 ? '\\' + b.toString(8).padStart(3, '0') : String.fromCharCode(b) }).join('') + ')'

export function buildPdf(blocks: Block[], title = ''): Uint8Array {
  const lines = layout(blocks)
  const pages: string[][] = [[]]
  let y = PAGE.h - PAGE.margin
  const bottom = PAGE.margin + 10
  const newPage = () => { pages.push([]); y = PAGE.h - PAGE.margin }
  // A line that only carries a list marker sits on the same baseline as the text line after it.
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]
    const sameRow = ln.leading === 0
    const need = sameRow ? 0 : ln.before + ln.leading + (ln.keep ? ln.leading * 2 : 0)
    if (!sameRow && y - need < bottom && pages[pages.length - 1].length) newPage()
    const ops = pages[pages.length - 1]
    if (!sameRow) y -= ln.before + ln.leading
    const base = y + (sameRow ? 0 : 0)
    if (ln.image) { ops.push(`q ${num(ln.image.w)} 0 0 ${num(ln.image.h)} ${num(PAGE.margin)} ${num(base)} cm /Im${ln.image.n} Do Q`); continue }
    if (ln.rule) { ops.push(`0.75 G 0.6 w ${num(PAGE.margin)} ${num(base + 3)} m ${num(PAGE.w - PAGE.margin)} ${num(base + 3)} l S`); continue }
    if (ln.code) ops.push(`0.95 g ${num(PAGE.margin)} ${num(base - 3)} ${num(PAGE.w - PAGE.margin * 2)} ${num(ln.leading)} re f`)
    let x = PAGE.margin + ln.x
    for (const s of ln.segs) {
      if (!s.text) continue
      ops.push(`${num(s.gray)} g BT /F${s.font + 1} ${num(s.size)} Tf ${num(x)} ${num(base)} Td ${pdfStr(s.text)} Tj ET`)
      x += textWidth(s.text, s.font, s.size)
    }
  }
  const total = pages.length
  pages.forEach((ops, i) => ops.push(`0.5 g BT /F1 8 Tf ${num(PAGE.w / 2 - 22)} ${num(PAGE.margin - 22)} Td ${pdfStr(`Page ${i + 1} of ${total}`)} Tj ET`))

  const objs: string[] = []
  const add = (body: string) => { objs.push(body); return objs.length }
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('') // pages, filled in below
  const fonts = ['Helvetica', 'Helvetica-Bold', 'Courier', 'Helvetica-Oblique'].map(f => add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`))
  const info = add(`<< /Title ${pdfStr(pdfSafe(title).slice(0, 120))} /Producer (NOVA Copilot) >>`)
  const pictures = blocks.flatMap(b => b.type === 'image' ? [b] : []).map(p => {
    let bytes = ''
    for (let i = 0; i < p.data.length; i += 8192) bytes += String.fromCharCode(...p.data.subarray(i, i + 8192))
    return add(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.data.length} >>\nstream\n${bytes}\nendstream`)
  })
  const xobjects = pictures.length ? ` /XObject << ${pictures.map((id, i) => `/Im${i} ${id} 0 R`).join(' ')} >>` : ''
  const kids: number[] = []
  for (const ops of pages) {
    const stream = ops.join('\n')
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << ${fonts.map((f, i) => `/F${i + 1} ${f} 0 R`).join(' ')} >>${xobjects} >> /Contents ${content} 0 R >>`))
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = pdf.length
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Uint8Array.from(pdf, ch => ch.charCodeAt(0) & 255)
}
