import { describe, expect, it } from 'vitest'
import { buildPdf, sessionBlocks } from './exporter'

describe('pictures in a PDF', () => {
  it('puts each picture after its name', () => {
    const pictures = new Map([['n1', { data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), w: 800, h: 600 }]])
    const blocks = sessionBlocks('t', 'm', [{ id: 'n1', kind: 'note', content: '▣ Image shared · a.jpg' }], pictures)
    const pdf = Array.from(buildPdf(blocks), b => String.fromCharCode(b)).join('')
    expect(pdf).toContain('/Filter /DCTDecode')
    expect(pdf).toContain('/Im0 Do')
  })
})
