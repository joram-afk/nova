import { describe, expect, it } from 'vitest'
import { buildXlsx, parseChart, parseCsv, parseFlow } from './blocks'

describe('answer blocks', () => {
  it('reads charts and flows and rejects bad ones', () => {
    expect(parseChart('{"type":"bar","labels":["a"],"series":[{"name":"x","data":[2]}]}')?.series[0].data).toEqual([2])
    expect(parseChart('{"type":"bar"')).toBeNull()
    expect(parseFlow('A -> B: yes')).toEqual([{ from: 'A', to: 'B', label: 'yes' }])
  })
  it('makes a spreadsheet that never runs text as a formula', () => {
    expect(parseCsv('a,"b,c"\n1,2')).toEqual([['a', 'b,c'], ['1', '2']])
    const xml = new TextDecoder().decode(buildXlsx([['=1+1', '5']]))
    expect(xml).toContain('<t xml:space="preserve">=1+1</t>')
    expect(xml).toContain('<v>5</v>')
  })
})
