import { describe, expect, it } from 'vitest'
import { speakable, speechChunks } from './speak'

describe('read aloud', () => {
  it('leaves out formatting and sources', () => {
    expect(speakable('**Hello** [there](https://a.com)\n\nSources: [b](https://b.com)')).toBe('Hello there')
  })
  it('splits long text without losing words', () => {
    const text = 'This is a sentence. '.repeat(40).trim()
    const parts = speechChunks(text)
    expect(parts.every(p => p.length <= 180)).toBe(true)
    expect(parts.join(' ')).toBe(text)
  })
})
