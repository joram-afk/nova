// Reading a shared screen without wasting the AI quota. Everything here is plain arithmetic, so it is easy to test.
//
// The screen is looked at every second or so as a small grey picture (192 x 108). JC AI only asks the AI to read it when
//   1. the screen really differs from the last one it read (a new line of text counts, a blinking cursor does not),
//   2. the screen has stopped moving (not in the middle of a scroll or a page change), and
//   3. enough time has passed since the last read. That gap doubles each time a read finds nothing new.

export const THUMB_W = 192
export const THUMB_H = 108
export const DETAIL_W = 384
export const DETAIL_H = 216

export const WATCH = {
  tickMs: 1500, // how often the screen is looked at
  delta: 24, // a grey pixel counts as changed when it moved by more than this (out of 255)
  minDrift: 0.003, // share of pixels that must differ from the last read before another read is worth it
  still: 0.003, // share of pixels that may move between two looks and still count as "not moving"
  stillNeeded: 2, // this many quiet looks in a row = the screen has settled
  maxWaitMs: 10_000, // a screen that never settles (a video call) is read anyway after this long
  baseGap: 15_000, // shortest wait between two reads
  maxGap: 120_000 // longest wait after many reads that found nothing new
}

// Colour to grey, one number per pixel, from canvas pixel data (r, g, b, a, r, g, b, a ...).
export function grayOf(rgba: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(Math.floor(rgba.length / 4))
  for (let i = 0, p = 0; p < out.length; i += 4, p++) out[p] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000
  return out
}

// The share of pixels that changed by more than `delta`.
export function changedFraction(a: ArrayLike<number>, b: ArrayLike<number>, delta = WATCH.delta): number {
  const n = Math.min(a.length, b.length)
  if (!n) return 0
  let c = 0
  for (let i = 0; i < n; i++) if (Math.abs(a[i] - b[i]) > delta) c++
  return c / n
}

export interface WatchState {
  baseline: ArrayLike<number> | null // the screen as it was when it was last read
  prev: ArrayLike<number> | null // the screen at the previous look
  stillTicks: number // quiet looks in a row
  changedSince: number | null // when the screen first differed from the baseline
  lastRead: number
  gap: number // the current shortest wait between reads
}
export const newWatch = (): WatchState => ({ baseline: null, prev: null, stillTicks: 0, changedSince: null, lastRead: 0, gap: WATCH.baseGap })

// One look at the screen. Says whether to read it now, and what to remember for the next look.
export function decideWatch(st: WatchState, sig: ArrayLike<number>, now: number): { state: WatchState; read: boolean } {
  const motion = st.prev ? changedFraction(st.prev, sig) : 0
  const stillTicks = motion <= WATCH.still ? st.stillTicks + 1 : 0
  if (!st.baseline) return { state: { ...st, baseline: sig, prev: sig, stillTicks, changedSince: null, lastRead: now }, read: true } // the first look
  if (changedFraction(st.baseline, sig) < WATCH.minDrift) return { state: { ...st, prev: sig, stillTicks, changedSince: null }, read: false }
  const since = st.changedSince ?? now
  const settled = stillTicks >= WATCH.stillNeeded || now - since >= WATCH.maxWaitMs
  if (settled && now - st.lastRead >= st.gap) return { state: { ...st, baseline: sig, prev: sig, stillTicks: 0, changedSince: null, lastRead: now }, read: true }
  return { state: { ...st, prev: sig, stillTicks, changedSince: since }, read: false }
}

// After a read: new content means looking often again, the same content means looking less often.
export function afterRead(st: WatchState, fresh: boolean): WatchState {
  return { ...st, gap: fresh ? WATCH.baseGap : Math.min(st.gap * 2, WATCH.maxGap) }
}

// How alike two readings of the screen are, from 0 (nothing in common) to 1 (the same words).
export function textSimilarity(a: string, b: string): number {
  const words = (s: string) => new Set(String(s).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
  const x = words(a), y = words(b)
  if (!x.size && !y.size) return 1
  if (!x.size || !y.size) return 0
  let common = 0
  for (const w of x) if (y.has(w)) common++
  return common / (x.size + y.size - common)
}
export const SAME_SCREEN = 0.85

// How much fine detail (small text, code, tables) a screen has: the share of neighbouring pixels that differ sharply.
export function detailScore(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 2 || h < 1 || gray.length < w * h) return 0
  let c = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w - 1; x++) if (Math.abs(gray[y * w + x] - gray[y * w + x + 1]) > 28) c++
  return c / (h * (w - 1))
}

// A sharper picture costs the AI more to read (roughly 1,000 against 500 units), so it is used where it pays off:
// a region you chose, a screen you asked JC AI to read, or a screen full of small text.
export interface Profile { maxW: number; quality: number }
export const DETAILED = 0.08 // small text scores 0.11 to 0.22, a slide with big text 0.06, a video call 0.01
export function captureProfile(detail: number, manual: boolean, region = false): Profile {
  if (region) return { maxW: 1920, quality: 0.88 } // a small crop is cheap, so keep every pixel of it
  if (manual) return { maxW: detail >= DETAILED ? 1920 : 1536, quality: 0.85 }
  return detail >= DETAILED ? { maxW: 1536, quality: 0.8 } : { maxW: 1280, quality: 0.7 }
}

// ---------- choosing a region on a frozen screen ----------
export interface Box { width: number; height: number }
export interface Rect { left: number; top: number; width: number; height: number }

// Where a picture sits inside a box when it is shown whole (object-fit: contain).
export function containRect(box: Box, source: Box): Rect {
  if (!box.width || !box.height || !source.width || !source.height) return { left: 0, top: 0, width: 0, height: 0 }
  const k = Math.min(box.width / source.width, box.height / source.height)
  const width = source.width * k, height = source.height * k
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height }
}

// The dragged box (in the coordinates of the box the picture is shown in) as pixels of the real screen picture.
// Returns null when the drag is too small to be a choice.
export function cropRect(drag: { x0: number; y0: number; x1: number; y1: number }, shown: Rect, source: Box, minPx = 24): { x: number; y: number; w: number; h: number } | null {
  if (!shown.width || !shown.height) return null
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  const x0 = clamp(Math.min(drag.x0, drag.x1) - shown.left, 0, shown.width)
  const x1 = clamp(Math.max(drag.x0, drag.x1) - shown.left, 0, shown.width)
  const y0 = clamp(Math.min(drag.y0, drag.y1) - shown.top, 0, shown.height)
  const y1 = clamp(Math.max(drag.y0, drag.y1) - shown.top, 0, shown.height)
  const kx = source.width / shown.width, ky = source.height / shown.height
  const x = Math.round(x0 * kx), y = Math.round(y0 * ky)
  const w = Math.min(source.width - x, Math.round((x1 - x0) * kx)), h = Math.min(source.height - y, Math.round((y1 - y0) * ky))
  return w >= minPx && h >= minPx ? { x, y, w, h } : null
}
