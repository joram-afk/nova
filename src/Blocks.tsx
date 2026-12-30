import { useEffect, useRef, useState } from 'react'
import './blocks.css'
import { parseCsv, previewDoc, runnerDoc, saveExcel } from './lib/blocks'
import type { ChartSpec, Edge } from './lib/blocks'

const COLOURS = ['#8b6cf6', '#1f9fd1', '#2fae72', '#e58a3c']

export function Chart({ spec }: { spec: ChartSpec }) {
  const { type, title, labels, series } = spec
  const W = 320, H = 180
  const all = series.flatMap(s => s.data)
  const top = Math.max(0, ...all), low = Math.min(0, ...all), span = top - low || 1
  const y = (v: number) => 10 + ((top - v) / span) * (H - 20)
  const step = W / labels.length
  const slices = series[0].data.map(v => Math.max(0, v))
  const total = slices.reduce((a, b) => a + b, 0) || 1
  let angle = -Math.PI / 2
  return (
    <figure className="nova-chart">
      {title && <figcaption>{title}</figcaption>}
      {type === 'pie' ? (
        <svg viewBox="0 0 180 180" role="img" aria-label={title || 'Pie chart'}>
          {slices.map((v, i) => {
            if (v === total) return <circle key={i} cx="90" cy="90" r="80" fill={COLOURS[i % 4]} />
            const from = angle; angle += (v / total) * Math.PI * 2
            const at = (a: number) => `${90 + 80 * Math.cos(a)} ${90 + 80 * Math.sin(a)}`
            return <path key={i} d={`M90 90L${at(from)}A80 80 0 ${v / total > .5 ? 1 : 0} 1 ${at(angle)}Z`} fill={COLOURS[i % 4]} opacity={1 - Math.floor(i / 4) * .35} />
          })}
        </svg>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title || 'Chart'}>
          <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".3" />
          {series.map((s, k) => type === 'bar'
            ? s.data.map((v, i) => { const w = (step * .7) / series.length; return <rect key={`${k}-${i}`} x={i * step + step * .15 + k * w} y={Math.min(y(v), y(0))} width={w} height={Math.abs(y(v) - y(0))} fill={COLOURS[k]}><title>{`${labels[i]}: ${v}`}</title></rect> })
            : <g key={k} fill={COLOURS[k]}><polyline points={s.data.map((v, i) => `${(i + .5) * step},${y(v)}`).join(' ')} fill="none" stroke={COLOURS[k]} strokeWidth="2.5" />{s.data.map((v, i) => <circle key={i} cx={(i + .5) * step} cy={y(v)} r="3.5"><title>{`${labels[i]}: ${v}`}</title></circle>)}</g>)}
        </svg>
      )}
      {series.length > 1 && type !== 'pie' && <div className="nova-key">{series.map((s, i) => <span key={i}><i style={{ background: COLOURS[i] }} />{s.name}</span>)}</div>}
      {/* the values in words, so nothing depends on reading the picture */}
      <table><tbody>{labels.map((l, i) => <tr key={i}><th>{type === 'pie' && <i style={{ background: COLOURS[i % 4] }} />}{l}</th>{series.map((s, k) => <td key={k}>{s.data[i]}</td>)}</tr>)}</tbody></table>
    </figure>
  )
}

export function Flow({ edges }: { edges: Edge[] }) {
  return (
    <div className="nova-flow" role="list" aria-label="Flowchart">
      {edges.map((e, i) => (
        <div className="nova-step" role="listitem" key={i}>
          {edges[i - 1]?.to !== e.from && <b>{e.from}</b>}
          <span aria-label="leads to">↓{e.label ? ` ${e.label}` : ''}</span>
          <b>{e.to}</b>
        </div>
      ))}
    </div>
  )
}

export function Preview({ code }: { code: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="nova-tools">
      <button type="button" onClick={() => setOpen(!open)}>{open ? 'Close preview' : 'Run preview'}</button>
      {open && <iframe className="nova-preview" title="Preview" sandbox="allow-scripts" srcDoc={previewDoc(code)} />}
    </div>
  )
}

export function RunCode({ code }: { code: string }) {
  const [run, setRun] = useState(0)
  const [lines, setLines] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const m = e.data?.nova
      if (typeof m?.line === 'string') setLines(l => [...l, m.line])
      if (m?.done) setBusy(false)
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [])
  return (
    <div className="nova-tools">
      <button type="button" disabled={busy} onClick={() => { setLines([]); setBusy(true); setRun(run + 1) }}>{busy ? 'Running…' : 'Run code'}</button>
      {run > 0 && <iframe key={run} ref={frame} hidden title="Code runner" sandbox="allow-scripts" srcDoc={runnerDoc(code)} />}
      {run > 0 && <pre className="nova-output" aria-live="polite">{lines.join('\n') || (busy ? '' : 'Finished with no output.')}</pre>}
    </div>
  )
}

export function ExcelButton({ csv }: { csv: string }) {
  return <div className="nova-tools"><button type="button" onClick={() => saveExcel(parseCsv(csv))}>Download Excel</button></div>
}

export function TableBox({ children }: { children?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const save = () => saveExcel(Array.from(box.current?.querySelectorAll('tr') ?? [], tr => Array.from(tr.children, c => c.textContent ?? '')))
  return (
    <>
      <div className="md-table" ref={box}><table>{children}</table></div>
      <div className="nova-tools"><button type="button" onClick={save}>Download Excel</button></div>
    </>
  )
}
