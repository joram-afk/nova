// Reading the chart, flowchart and table blocks JC AI writes, and building an Excel file from rows.
import { zipStore } from './exporter'

export interface ChartSpec { type: 'bar' | 'line' | 'pie'; title: string; labels: string[]; series: { name: string; data: number[] }[] }

export function parseChart(text: string): ChartSpec | null {
  try {
    const j = JSON.parse(text)
    const labels: string[] = Array.isArray(j.labels) ? j.labels.slice(0, 20).map(String) : []
    const series = (Array.isArray(j.series) ? j.series : []).slice(0, 4).map((s: any) => ({ name: String(s?.name ?? ''), data: labels.map((_, i) => Number(s?.data?.[i])) }))
    if (!['bar', 'line', 'pie'].includes(j.type) || !labels.length || !series.length) return null
    if (series.some((s: { data: number[] }) => s.data.some(n => !Number.isFinite(n)))) return null
    return { type: j.type, title: String(j.title ?? ''), labels, series }
  } catch { return null }
}

// Lines such as "Start -> Check password: yes"
export interface Edge { from: string; to: string; label: string }
export function parseFlow(text: string): Edge[] {
  return text.split('\n').flatMap(line => {
    const m = /^\s*(.+?)\s*->\s*([^:]+?)\s*(?::\s*(.*))?$/.exec(line)
    return m ? [{ from: m[1], to: m[2], label: (m[3] ?? '').trim() }] : []
  }).slice(0, 30)
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]]
  let cell = '', quoted = false
  const t = text.replace(/\r/g, '').replace(/\n+$/, '')
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (quoted) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false; else cell += c }
    else if (c === '"' && !cell) quoted = true
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = '' }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]) }
    else cell += c
  }
  rows[rows.length - 1].push(cell)
  return rows
}

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const column = (i: number): string => (i >= 26 ? column(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))

export function buildXlsx(rows: string[][]): Uint8Array {
  const enc = new TextEncoder()
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const sheet = rows.map((r, y) => `<row r="${y + 1}">` + r.map((v, x) => {
    const ref = `${column(x)}${y + 1}`
    // plain numbers become numbers; text (including anything starting with "=") stays text and is never run as a formula
    return /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v.trim()) ? `<c r="${ref}"><v>${v.trim()}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
  }).join('') + '</row>').join('')
  const rel = (id: string, type: string, target: string) => `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`
  const files: [string, string][] = [
    ['[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
    ['_rels/.rels', rel('rId1', 'officeDocument', 'xl/workbook.xml')],
    ['xl/workbook.xml', `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', rel('rId1', 'worksheet', 'worksheets/sheet1.xml')],
    ['xl/worksheets/sheet1.xml', `${head}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`]
  ]
  return zipStore(files.map(([name, body]) => ({ name, data: enc.encode(body) })))
}

export function saveFile(bytes: Uint8Array, name: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
}
export const saveExcel = (rows: string[][]) => saveFile(buildXlsx(rows), 'nova-table.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')

// ---------- the locked-off box for previews and code ----------
// No network, and (through the iframe's sandbox) no access to the app, its storage or the sign-in.
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:">`
export const previewDoc = (html: string) => `<!doctype html>${POLICY}<meta name="viewport" content="width=device-width, initial-scale=1">${html}`

// The code runs in a worker, so an endless loop can be stopped after a few seconds.
export function runnerDoc(code: string, limit = 5000): string {
  const prelude = `const __out=(...a)=>postMessage({line:a.map(v=>{try{return typeof v==='string'?v:v instanceof Error?String(v):JSON.stringify(v)??String(v)}catch{return String(v)}}).join(' ')});console.log=console.info=console.warn=console.error=__out;\n`
  const source = JSON.stringify(`${prelude};(async()=>{\n${code}\n})().then(()=>postMessage({done:true}),e=>{__out(String(e));postMessage({done:true})})`).replace(/</g, '\\u003c')
  return `<!doctype html>${POLICY}<script>
const tell = m => parent.postMessage({ nova: m }, '*')
const w = new Worker(URL.createObjectURL(new Blob([${source}], { type: 'text/javascript' })))
const end = line => { w.terminate(); if (line) tell({ line }); tell({ done: true }) }
const timer = setTimeout(() => end('Stopped: the code ran for too long.'), ${limit})
let count = 0
w.onmessage = e => { if (e.data.done) { clearTimeout(timer); end() } else if (++count <= 200) tell({ line: String(e.data.line).slice(0, 2000) }) }
w.onerror = e => { e.preventDefault(); clearTimeout(timer); end(e.message || 'The code could not run.') }
</script>`
}
