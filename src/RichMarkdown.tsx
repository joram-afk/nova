import { isValidElement, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import 'katex/dist/katex.min.css'
import './rich.css'
import { normalizeMath } from './lib/markdown'
import { Chart, ExcelButton, Flow, Preview, RunCode, TableBox } from './Blocks'
import { parseChart, parseFlow } from './lib/blocks'

// The plain text inside a block of rendered code, for the Copy button.
function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const child = isValidElement(children) ? (children as ReactElement<{ className?: string }>) : null
  const lang = /language-([\w-]+)/.exec(child?.props.className || '')?.[1]
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(textOf(children).replace(/\n$/, ''))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked */ }
  }
  // some block types are drawn or can be used, not just read
  const source = textOf(children).replace(/\n$/, '')
  if (lang === 'chart') { const spec = parseChart(source); if (spec) return <Chart spec={spec} /> }
  if (lang === 'flow') { const edges = parseFlow(source); if (edges.length) return <Flow edges={edges} /> }
  const tool = lang === 'html' ? <Preview code={source} />
    : lang === 'js' || lang === 'javascript' ? <RunCode code={source} />
    : lang === 'csv' ? <ExcelButton csv={source} /> : null

  return (
    <>
    <div className="code-block">
      <div className="code-head"><span>{lang || 'code'}</span><button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
      <pre>{children}</pre>
    </div>
    {tool}
    </>
  )
}

const components = {
  pre: CodeBlock,
  // wide tables scroll sideways inside their own box instead of stretching the page
  table: TableBox,
  a: ({ href, children }: { href?: string; children?: ReactNode }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
} as unknown as Components

const inlineComponents = { ...components, p: ({ children }: { children?: ReactNode }) => <>{children}</> } as unknown as Components

export default function RichMarkdown({ text, inline }: { text: string; inline?: boolean }) {
  return (
    <div className={inline ? 'rich rich-inline' : 'rich'}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath] as never}
        rehypePlugins={[rehypeKatex, [rehypeHighlight, { ignoreMissing: true }]] as never}
        components={inline ? inlineComponents : components}
      >
        {normalizeMath(text)}
      </ReactMarkdown>
    </div>
  )
}
