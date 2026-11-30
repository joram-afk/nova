// Prepares AI text for the rich renderer (tables, code, maths). Pure, so it is easy to test.

// Run a fix only on text that is not code: leaves ```fenced``` blocks and `inline code` exactly as written.
function outsideCode(text: string, fix: (s: string) => string): string {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, i) => (i % 2 === 1 ? part : fix(part)))
    .join('')
}

// A dollar sign before a plain amount ("$5", "$1,200.50") is money, not maths. Escape it so it prints as a dollar sign.
// Real formulas such as $x^2$, $2x$ or $5 + 3$ are left alone.
function escapeMoney(line: string): string {
  let out = ''
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '$' && line[i - 1] !== '\\' && line[i - 1] !== '$' && line[i + 1] !== '$') {
      const rest = line.slice(i + 1)
      const num = rest.match(/^\d[\d,]*(?:\.\d+)?/)
      if (num) {
        const after = rest.slice(num[0].length)
        const looksLikeMoney = after === '' || /^[\s.,;:)!?%\]kKmMbB]/.test(after)
        const close = rest.indexOf('$')
        const mathy = close >= 0 && /[=+\-*/^_\\{}]/.test(rest.slice(0, close))
        if (looksLikeMoney && !mathy) { out += '\\$'; continue }
      }
    }
    out += c
  }
  return out
}

export function normalizeMath(text: string): string {
  return outsideCode(String(text || ''), part =>
    part
      // \[ ... \] becomes a display formula and \( ... \) an inline one, which is what the maths renderer understands
      .replace(/\\\[([\s\S]+?)\\\]/g, (_m, f: string) => `\n$$\n${f.trim()}\n$$\n`)
      .replace(/\\\(([\s\S]+?)\\\)/g, (_m, f: string) => `$${f.trim()}$`)
      .split('\n').map(escapeMoney).join('\n'))
}
