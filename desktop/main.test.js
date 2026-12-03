const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

const pic = { isEmpty: () => false, toJPEG: () => Buffer.from('jpeg'), toDataURL: () => 'data:image/png;base64,AA' }
function makeFakeElectron() {
  const calls = { shortcuts: [], sent: [], windows: [], ipc: {}, openExternal: [], mediaHandler: null, permHandler: null }
  class Win {
    constructor(o) { this.o = o; this.destroyed = false; this.visible = false; this.min = false; this.focused = true; this.events = {}; this.onceEvents = {}; this.log = []; calls.windows.push(this)
      this.webContents = { send: (c, p) => calls.sent.push([this, c, p]), on: (e, f) => { (this.events['wc:' + e] ||= []).push(f) }, setWindowOpenHandler() {}, getURL: () => 'https://nova-copilot.vercel.app/' } }
    setMenuBarVisibility() {} loadURL(u) { this.url = u } loadFile(f) { this.file = f } setAlwaysOnTop(v) { this.log.push('top:' + v) }
    on(e, f) { (this.events[e] ||= []).push(f) } once(e, f) { this.onceEvents[e] = f }
    destroy() { this.destroyed = true }
    close() { if (this.destroyed) return; this.destroyed = true; (this.events.closed || []).forEach(f => f()) }
    isDestroyed() { return this.destroyed } isVisible() { return this.visible } hide() { this.visible = false } showInactive() { this.visible = true } show() { this.visible = true; this.min = false; this.log.push('show') }
    setIgnoreMouseEvents(v) { this.ignore = v } isMinimized() { return this.min } isFocused() { return this.focused } restore() { this.min = false; this.log.push('restore') }
    minimize() { this.min = true; this.log.push('minimize') } focus() { this.log.push('focus') }
    getMediaSourceId() { return this.o.title === 'NOVA COPILOT' ? 'window:99:0' : 'window:' + (100 + calls.windows.indexOf(this)) + ':0' }
  }
  const handlers = {}
  const electron = {
    app: { requestSingleInstanceLock: () => true, on: (e, f) => { handlers[e] = f }, whenReady: () => Promise.resolve(), quit() {}, getPath: () => '/tmp/nova-test-none' },
    BrowserWindow: Win,
    ipcMain: { on: (ch, f) => { calls.ipc[ch] = f } },
    globalShortcut: { register: (a, f) => { calls.shortcuts.push([a, f]); return !a.endsWith('+A') }, unregisterAll() {} },
    session: { defaultSession: { setPermissionRequestHandler: f => { calls.permHandler = f }, setDisplayMediaRequestHandler: (f, o) => { calls.mediaHandler = f; calls.mediaOpts = o } } },
    desktopCapturer: { getSources: async o => o.types.includes('window')
      ? [{ id: 'window:99:0', name: 'NOVA COPILOT' }, { id: 'window:11:0', name: 'Zoom Meeting', thumbnail: pic, appIcon: null }, { id: 'screen:0:0', name: 'Screen 1', thumbnail: pic }]
      : [{ id: 'screen:0' }] },
    shell: { openExternal: u => calls.openExternal.push(u) },
    screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }
  }
  return { electron, calls }
}

test('desktop main wires windows, hotkeys, media and ipc safely', async () => {
  const { electron, calls } = makeFakeElectron()
  const orig = Module._load
  Module._load = function (req, ...rest) { return req === 'electron' ? electron : orig.call(this, req, ...rest) }
  try { require('./main.js') } finally { Module._load = orig }
  await new Promise(r => setImmediate(r))
  const main = calls.windows[0]
  assert.strictEqual(main.url, 'https://nova-copilot.vercel.app')
  assert.strictEqual(main.o.webPreferences.contextIsolation, true)
  assert.strictEqual(main.o.webPreferences.nodeIntegration, false)
  assert.strictEqual(calls.shortcuts.length, 5)
  // a shortcut that could not register is reported to the app
  assert.ok(calls.sent.some(([, c, p]) => c === 'desktop:action' && p.type === 'notice' && /Shift\+A/.test(p.text)))
  // hotkey forwards to the app
  calls.shortcuts.find(([a]) => a.endsWith('+L'))[1]()
  assert.ok(calls.sent.some(([w, c, p]) => w === main && p && p.type === 'listen'))
  // overlay toggles and is always-on-top, taskbar-hidden
  calls.shortcuts.find(([a]) => a.endsWith('Space'))[1]()
  const ov = calls.windows[1]
  assert.ok(ov.visible && ov.o.alwaysOnTop && ov.o.skipTaskbar && ov.o.frame === false)
  // state only accepted from the main window, and cleaned
  calls.ipc['app:overlay-state']({ sender: {} }, { text: 'ignored' })
  calls.ipc['app:overlay-state']({ sender: main.webContents }, { text: 'hello', listening: true })
  assert.ok(calls.sent.some(([w, c, p]) => w === ov && c === 'overlay:state' && p.text === 'hello' && p.listening === true))
  // overlay actions are filtered
  const before = calls.sent.length
  calls.ipc['overlay:action']({ sender: ov.webContents }, { type: 'eval', code: 'x' })
  assert.strictEqual(calls.sent.length, before)
  calls.ipc['overlay:action']({ sender: ov.webContents }, { type: 'note', text: 'why?' })
  assert.ok(calls.sent.some(([w, c, p]) => w === main && p && p.type === 'note' && p.text === 'why?'))
  // click-through
  calls.ipc['overlay:ignore']({ sender: ov.webContents }, true)
  assert.strictEqual(ov.ignore, true)
  // permissions: only media/display-capture for NOVA's address
  let allowed; calls.permHandler({ getURL: () => 'https://nova-copilot.vercel.app/x' }, 'media', v => { allowed = v }); assert.strictEqual(allowed, true)
  calls.permHandler({ getURL: () => 'https://evil.com' }, 'media', v => { allowed = v }); assert.strictEqual(allowed, false)
  calls.permHandler({ getURL: () => 'https://nova-copilot.vercel.app' }, 'geolocation', v => { allowed = v }); assert.strictEqual(allowed, false)
  // meeting audio: the whole screen plus loopback sound, no picker
  let got; await calls.mediaHandler({ audioRequested: true }, v => { got = v })
  assert.deepStrictEqual(got, { video: { id: 'screen:0' }, audio: 'loopback' })
  assert.strictEqual(calls.mediaOpts.useSystemPicker, false)
  assert.strictEqual(calls.windows.length, 2) // no picker window was opened for that

  // sharing a screen to be read: NOVA's own picker opens, and NOVA's own window is not offered
  let chosen; const asked = calls.mediaHandler({ audioRequested: false }, v => { chosen = v })
  await new Promise(r => setImmediate(r))
  const pk = calls.windows[2]
  assert.ok(pk && /picker\.html$/.test(pk.file) && /picker-preload\.js$/.test(pk.o.webPreferences.preload))
  assert.strictEqual(pk.o.webPreferences.contextIsolation, true)
  pk.events['wc:did-finish-load'].forEach(f => f())
  const list = calls.sent.filter(([w, c]) => w === pk && c === 'picker:sources').at(-1)[2]
  assert.deepStrictEqual(list.map(x => x.name), ['Zoom Meeting', 'Screen 1']) // windows first, NOVA left out
  assert.strictEqual(list[0].kind, 'window'); assert.ok(list[0].thumb.startsWith('data:image/jpeg'))
  // a choice from some other window is ignored; one from the picker is used
  calls.ipc['picker:choose']({ sender: main.webContents }, 'window:11:0')
  assert.strictEqual(chosen, undefined)
  calls.ipc['picker:choose']({ sender: pk.webContents }, 'window:11:0')
  await asked
  assert.deepStrictEqual(chosen, { video: { id: 'window:11:0', name: 'Zoom Meeting', thumbnail: pic, appIcon: null } })
  assert.ok(pk.destroyed)

  // an id the picker was never shown cannot be chosen, and cancelling tells the app nothing was chosen
  let again; const asked2 = calls.mediaHandler({ audioRequested: false }, v => { again = v })
  await new Promise(r => setImmediate(r))
  const pk2 = calls.windows[3]
  calls.ipc['picker:choose']({ sender: pk2.webContents }, 'window:12345:0')
  await asked2
  assert.deepStrictEqual(again, {})
  let third; const asked3 = calls.mediaHandler({ audioRequested: false }, v => { third = v })
  await new Promise(r => setImmediate(r))
  calls.ipc['picker:cancel']({ sender: calls.windows[4].webContents })
  await asked3
  assert.deepStrictEqual(third, {})
  // closing the picker window with the X also counts as cancelling
  let fourth; const asked4 = calls.mediaHandler({ audioRequested: false }, v => { fourth = v })
  await new Promise(r => setImmediate(r))
  calls.windows[5].close()
  await asked4
  assert.deepStrictEqual(fourth, {})

  // snip: NOVA's window comes forward, and goes back afterwards only if it was in the background
  main.focused = false
  calls.ipc['app:focus']({ sender: {} }) // not from the app: ignored
  assert.ok(!main.log.includes('show'))
  calls.ipc['app:focus']({ sender: main.webContents })
  assert.ok(main.log.includes('show') && main.log.includes('focus'))
  calls.ipc['app:release']({ sender: main.webContents })
  assert.ok(main.min)
  main.min = false; main.focused = true; main.log.length = 0
  calls.ipc['app:focus']({ sender: main.webContents })
  calls.ipc['app:release']({ sender: main.webContents })
  assert.ok(!main.min) // it was already in front, so it stays
  // the hotkey and the panel's Snip button reach the app
  calls.shortcuts.find(([a]) => a.endsWith('Alt+R'))[1]()
  assert.ok(calls.sent.some(([w, c, p]) => w === main && p && p.type === 'snip'))
  // the app can show the floating panel so a snip's answer is visible
  ov.visible = false
  calls.ipc['app:show-overlay']({ sender: main.webContents })
  assert.ok(ov.visible)
})
