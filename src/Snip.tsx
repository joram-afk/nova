import { useEffect, useRef, useState } from 'react'
import { containRect, cropRect } from './lib/screen'

// The shared screen, frozen. Drag a box around what JC AI should read, then Send region.
// "Whole screen" sends the entire frozen picture instead. Esc cancels, Enter sends.
interface Props {
  url: string
  width: number // size of the real screen picture, in pixels
  height: number
  onDone: (rect: { x: number; y: number; w: number; h: number } | null) => void
  onCancel: () => void
}

export function SnipOverlay({ url, width, height, onDone, onCancel }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [done, setDone] = useState(false) // the finger is up: the box is chosen

  const pos = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const chosen = () => {
    const el = box.current
    if (!el || !drag) return null
    const r = el.getBoundingClientRect()
    return cropRect(drag, containRect({ width: r.width, height: r.height }, { width, height }), { width, height })
  }
  const send = () => onDone(chosen())

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
      else if (e.key === 'Enter' && chosen()) send()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const sel = drag && { left: Math.min(drag.x0, drag.x1), top: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) }
  const ok = done && Boolean(chosen())
  return (
    <div className="snip" role="dialog" aria-label="Choose what JC AI should read">
      <div className="snip-bar"><span>Drag a box around what JC AI should read</span></div>
      <div
        ref={box}
        className="snip-box"
        onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); const p = pos(e); setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); setDone(false) }}
        onPointerMove={e => { if (drag && !done) { const p = pos(e); setDrag({ ...drag, x1: p.x, y1: p.y }) } }}
        onPointerUp={() => { if (drag) setDone(true) }}
      >
        <img src={url} alt="The shared screen, frozen" draggable={false} />
        {sel && <div className="snip-sel" style={sel} />}
      </div>
      <div className="snip-actions">
        <button onClick={onCancel}>Cancel</button>
        <button onClick={() => onDone(null)}>Whole screen</button>
        <button className="primary" disabled={!ok} onClick={send}>Send region</button>
      </div>
    </div>
  )
}
