export const draftKey = (sessionId: string) => `nova.draft.${sessionId}`

// Strips formatting and the source list so they are not read out.
export const speakable = (t: string) => t
  .replace(/\n+Sources:[\s\S]*$/, '')
  .replace(/```[\s\S]*?```/g, ' code example. ')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s*[#>\-*]+\s*/gm, '')
  .replace(/[*_`$|]/g, '')
  .trim()

// Some browsers stop part-way through long speech, so it is read in short pieces.
export function speechChunks(t: string, max = 180): string[] {
  const out: string[] = []
  let cur = ''
  for (const word of t.split(/\s+/).filter(Boolean)) {
    if (cur && (cur.length + word.length >= max || (/[.!?]$/.test(cur) && cur.length > max / 2))) { out.push(cur); cur = '' }
    cur += (cur ? ' ' : '') + word
  }
  if (cur) out.push(cur)
  return out
}
