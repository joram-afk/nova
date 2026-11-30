import { Component, lazy, Suspense } from 'react'
import type { ReactNode } from 'react'

// The heavy renderer (tables, code colours, maths) loads only when first needed, so the app opens as fast as before.
// If it cannot load (offline, blocked), the plain text is shown instead and nothing breaks.
const loadRich = () => import('./RichMarkdown')
const RichMarkdown = lazy(loadRich)

export function preloadRich() { void loadRich().catch(() => undefined) }

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { /* the plain-text fallback is shown */ }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

export default function RichText({ text, fallback, inline }: { text: string; fallback?: ReactNode; inline?: boolean }) {
  const plain = fallback ?? <div className="rich-plain">{text}</div>
  return (
    <Boundary fallback={plain}>
      <Suspense fallback={plain}>
        <RichMarkdown text={text} inline={inline} />
      </Suspense>
    </Boundary>
  )
}
