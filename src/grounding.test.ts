import { describe, expect, it } from 'vitest'
import { groundingRule } from '../../api/assist'

describe('grounding', () => {
  it('asks for a guess label, and for sources only when there is a document', () => {
    expect(groundingRule(false)).toContain('My best guess')
    expect(groundingRule(false)).not.toContain('Source: ')
    expect(groundingRule(true)).toContain('Source: ')
    expect(groundingRule(true)).toContain('Not in your document')
  })
})
