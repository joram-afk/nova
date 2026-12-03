import { describe, expect, it } from 'vitest'
import { afterRead, captureProfile, changedFraction, containRect, cropRect, decideWatch, detailScore, grayOf, newWatch, textSimilarity, THUMB_H, THUMB_W, WATCH } from './screen'

const N = THUMB_W * THUMB_H
const blank = () => new Uint8Array(N).fill(240)
const withPixels = (base: Uint8Array, count: number, value = 20, start = 0) => { const c = base.slice(); for (let i = 0; i < count; i++) c[(start + i) % N] = value; return c }

// Runs a screen through the watcher, one look per tick, and returns the times (in seconds) at which it asked for a read.
function run(frames: (t: number) => Uint8Array, seconds: number, fresh = (_t: number) => true) {
  let st = newWatch()
  const reads: number[] = []
  for (let t = 0; t <= seconds * 1000; t += WATCH.tickMs) {
    const r = decideWatch(st, frames(t), t)
    st = r.state
    if (r.read) { reads.push(t / 1000); st = afterRead(st, fresh(t)) }
  }
  return reads
}

describe('grey and change', () => {
  it('turns colour pixels into grey', () => {
    expect([...grayOf([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255])]).toEqual([255, 0, 76])
  })
  it('counts only pixels that moved a lot', () => {
    const a = blank()
    expect(changedFraction(a, withPixels(a, 100, 230))).toBe(0) // 10 levels is nothing
    expect(changedFraction(a, withPixels(a, 100, 20))).toBeCloseTo(100 / N)
  })
})

describe('watching a screen', () => {
  it('reads once, then leaves a still screen alone', () => {
    expect(run(() => blank(), 600)).toEqual([0])
  })
  it('ignores a blinking cursor and a moving pointer', () => {
    expect(run(t => withPixels(blank(), 8, 20, (t / 1500) * 8), 300)).toEqual([0])
  })
  it('notices one new line of text, once it has settled', () => {
    const reads = run(t => (t < 20000 ? blank() : withPixels(blank(), 120)), 60)
    expect(reads).toEqual([0, 24]) // changed at 21s, steady for two looks, read at 24s
  })
  it('waits for a scroll to finish instead of reading half way', () => {
    const frame = (t: number) => (t < 20000 ? blank() : t < 30000 ? withPixels(blank(), 3000, 20, t) : withPixels(blank(), 3000, 20, 99999))
    const reads = run(frame, 80)
    expect(reads.length).toBe(2)
    expect(reads[1]).toBeGreaterThanOrEqual(30) // not while it was still moving
  })
  it('does not read more often than the gap allows', () => {
    const reads = run(t => withPixels(blank(), 500, 20, t / 3), 200, () => true) // always moving, always something new
    for (let i = 1; i < reads.length; i++) expect(reads[i] - reads[i - 1]).toBeGreaterThanOrEqual(WATCH.baseGap / 1000)
  })
  it('backs off when reads keep finding nothing new, and recovers when something is new', () => {
    const video = (t: number) => withPixels(blank(), 3000, 20, t) // a video call that never stops moving
    const quiet = run(video, 900, () => false)
    const gaps = quiet.slice(1).map((r, i) => r - quiet[i])
    expect(gaps.at(-1)).toBe(WATCH.maxGap / 1000)
    expect(gaps[1]).toBeGreaterThan(gaps[0])
    expect(quiet.length).toBeLessThan(run(video, 900, () => true).length) // far fewer AI calls
    expect(afterRead({ ...newWatch(), gap: 60000 }, true).gap).toBe(WATCH.baseGap)
  })
})

describe('same words on screen', () => {
  it('sees a repeat and a real change', () => {
    const a = 'Question 3: What is the difference between a mean and a median? Answer in two sentences. Marks: 5. Use one example for each, explain when the median is the better choice, and state any assumption you make about the data. Time left 12 minutes.'
    expect(textSimilarity(a, a.replace('12 minutes', '11 minutes'))).toBeGreaterThan(0.85) // a ticking clock is not a new screen
    expect(textSimilarity(a, a.replace('Question 3', 'Question 4').replace('median', 'mode'))).toBeLessThan(1)
    expect(textSimilarity(a, 'Zoom meeting chat. Joram joined. Alice: hello everyone, shall we start?')).toBeLessThan(0.2)
    expect(textSimilarity('', '')).toBe(1)
    expect(textSimilarity('hello there world', '')).toBe(0)
  })
})

describe('quality of the picture sent', () => {
  it('uses the sharp setting for fine detail, a region and a manual read', () => {
    expect(captureProfile(0.01, false)).toEqual({ maxW: 1280, quality: 0.7 })
    expect(captureProfile(0.1, false).maxW).toBe(1536)
    expect(captureProfile(0.01, true).maxW).toBe(1536)
    expect(captureProfile(0.1, true).maxW).toBe(1920)
    expect(captureProfile(0, false, true)).toEqual({ maxW: 1920, quality: 0.88 })
  })
  it('scores detail: plain screens low, busy ones high', () => {
    const w = 64, h = 36
    const plain = new Uint8Array(w * h).fill(200)
    const striped = Uint8Array.from({ length: w * h }, (_, i) => (i % 2 ? 40 : 230))
    expect(detailScore(plain, w, h)).toBe(0)
    expect(detailScore(striped, w, h)).toBe(1)
  })
})

describe('choosing a region', () => {
  const source = { width: 1920, height: 1080 }
  it('finds where the picture sits in a taller box', () => {
    expect(containRect({ width: 400, height: 400 }, source)).toEqual({ left: 0, top: (400 - 225) / 2, width: 400, height: 225 })
    expect(containRect({ width: 0, height: 10 }, source).width).toBe(0)
  })
  it('turns a drag into pixels of the real screen', () => {
    const shown = containRect({ width: 960, height: 540 }, source) // shown at half size
    expect(cropRect({ x0: 100, y0: 50, x1: 300, y1: 150 }, shown, source)).toEqual({ x: 200, y: 100, w: 400, h: 200 })
  })
  it('works whichever way the finger is dragged, and stays inside the picture', () => {
    const shown = containRect({ width: 960, height: 540 }, source)
    expect(cropRect({ x0: 300, y0: 150, x1: 100, y1: 50 }, shown, source)).toEqual({ x: 200, y: 100, w: 400, h: 200 })
    expect(cropRect({ x0: -50, y0: -50, x1: 5000, y1: 5000 }, shown, source)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 })
  })
  it('ignores a tap that is too small to be a choice', () => {
    const shown = containRect({ width: 960, height: 540 }, source)
    expect(cropRect({ x0: 100, y0: 100, x1: 103, y1: 104 }, shown, source)).toBeNull()
  })
})
