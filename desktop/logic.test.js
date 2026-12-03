const test = require('node:test')
const assert = require('node:assert')
const { DEFAULT_URL, HOTKEYS, normalizeUrl, cleanOverlayState, cleanOverlayAction, isInternal, orderSources, pickerEntry } = require('./logic')

test('normalizeUrl adds https, trims paths, rejects other schemes', () => {
  assert.strictEqual(normalizeUrl('nova-copilot.vercel.app/x?y=1'), 'https://nova-copilot.vercel.app')
  assert.strictEqual(normalizeUrl('  '), DEFAULT_URL)
  assert.strictEqual(normalizeUrl('javascript:alert(1)'), null)
  assert.strictEqual(normalizeUrl('file:///etc/passwd'), null)
})
test('cleanOverlayState caps text and coerces flags', () => {
  const s = cleanOverlayState({ text: 'a'.repeat(9000), listening: 1, extra: 'x' })
  assert.strictEqual(s.text.length, 4000)
  assert.strictEqual(s.listening, true)
  assert.strictEqual(s.capturing, false)
  assert.deepStrictEqual(Object.keys(s).sort(), ['busy', 'capturing', 'listening', 'text', 'title'])
  assert.strictEqual(cleanOverlayState(null).text, '')
})
test('cleanOverlayAction allows only known actions', () => {
  assert.deepStrictEqual(cleanOverlayAction({ type: 'ask' }), { type: 'ask' })
  assert.deepStrictEqual(cleanOverlayAction({ type: 'note', text: '  hi ' }), { type: 'note', text: 'hi' })
  assert.strictEqual(cleanOverlayAction({ type: 'eval' }), null)
  assert.strictEqual(cleanOverlayAction('ask'), null)
})
test('isInternal compares origins', () => {
  assert.ok(isInternal('https://nova-copilot.vercel.app/a', 'https://nova-copilot.vercel.app'))
  assert.ok(!isInternal('https://evil.com', 'https://nova-copilot.vercel.app'))
  assert.ok(!isInternal('not a url', 'https://nova-copilot.vercel.app'))
})
test('hotkeys are unique', () => {
  assert.strictEqual(new Set(HOTKEYS.map(h => h.accelerator)).size, HOTKEYS.length)
})

test('the snip shortcut exists and can also be pressed from the overlay', () => {
  assert.ok(HOTKEYS.some(h => h.action === 'snip'))
  assert.deepStrictEqual(cleanOverlayAction({ type: 'snip' }), { type: 'snip' })
})
test('orderSources puts windows first by name, then screens, and leaves out NOVA and untitled windows', () => {
  const list = [
    { id: 'screen:1:0', name: 'Screen 1' },
    { id: 'window:5:0', name: 'zoom Meeting' },
    { id: 'window:9:0', name: 'NOVA COPILOT' },
    { id: 'window:7:0', name: '   ' },
    { id: 'window:6:0', name: 'Chrome' },
    { id: 'screen:2:0', name: 'Screen 2' },
    null, { name: 'no id' }
  ]
  const out = orderSources(list, ['window:9:0'])
  assert.deepStrictEqual(out.map(s => s.name), ['Chrome', 'zoom Meeting', 'Screen 1', 'Screen 2'])
  assert.deepStrictEqual(orderSources(undefined), [])
  assert.strictEqual(orderSources(Array.from({ length: 200 }, (_, i) => ({ id: 'window:' + i + ':0', name: 'w' + i }))).length, 60)
})
test('pickerEntry says whether a source is a screen or a window', () => {
  assert.deepStrictEqual(pickerEntry({ id: 'screen:1:0', name: ' Screen 1 ' }, 'data:t', ''), { id: 'screen:1:0', kind: 'screen', name: 'Screen 1', thumb: 'data:t', icon: '' })
  assert.strictEqual(pickerEntry({ id: 'window:3:0', name: 'x'.repeat(500) }).name.length, 120)
  assert.strictEqual(pickerEntry({ id: 'window:3:0', name: 'a' }).kind, 'window')
})
