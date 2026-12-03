const { app, BrowserWindow, ipcMain, globalShortcut, session, desktopCapturer, shell, screen } = require('electron')
const fs = require('fs')
const path = require('path')
const { HOTKEYS, normalizeUrl, cleanOverlayState, cleanOverlayAction, isInternal, orderSources, pickerEntry } = require('./logic')

let mainWin = null
let overlay = null
let lastState = cleanOverlayState({})
let appUrl = ''
let picker = null // the open "choose what to share" window: { win, byId, finish }
let backgroundBeforeSnip = false // NOVA's window was behind other windows when a snip began, so it goes back afterwards

// The web app address: NOVA_URL env var, else config.json in the app's data folder, else the default.
function loadUrl() {
  let fromFile = ''
  try { fromFile = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'config.json'), 'utf8')).url } catch { /* no config yet */ }
  return normalizeUrl(process.env.NOVA_URL || fromFile) || normalizeUrl('')
}

function sendToApp(channel, payload) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(channel, payload)
}

function createMain() {
  mainWin = new BrowserWindow({
    width: 1200, height: 800, minWidth: 420, minHeight: 600, backgroundColor: '#0b0f1a', title: 'NOVA COPILOT',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  mainWin.setMenuBarVisibility(false)
  mainWin.loadURL(appUrl)
  // Links to other sites open in the normal browser, never inside NOVA.
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWin.webContents.on('will-navigate', (e, url) => {
    if (!isInternal(url, appUrl)) { e.preventDefault(); if (/^https?:\/\//i.test(url)) void shell.openExternal(url) }
  })
  mainWin.on('closed', () => { mainWin = null; if (overlay && !overlay.isDestroyed()) overlay.destroy(); app.quit() })
}

function createOverlay() {
  const area = screen.getPrimaryDisplay().workArea
  const w = 380, h = 280
  overlay = new BrowserWindow({
    width: w, height: h, x: area.x + area.width - w - 16, y: area.y + area.height - h - 16,
    minWidth: 260, minHeight: 150, frame: false, show: false, alwaysOnTop: true, skipTaskbar: true,
    resizable: true, fullscreenable: false, backgroundColor: '#0b0f1a',
    webPreferences: { preload: path.join(__dirname, 'overlay-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  overlay.setAlwaysOnTop(true, 'screen-saver')
  overlay.loadFile(path.join(__dirname, 'overlay.html'))
  overlay.webContents.on('did-finish-load', () => overlay && overlay.webContents.send('overlay:state', lastState))
  overlay.on('closed', () => { overlay = null })
}

function toggleOverlay() {
  if (!overlay || overlay.isDestroyed()) createOverlay()
  if (overlay.isVisible()) overlay.hide()
  else { overlay.showInactive(); overlay.webContents.send('overlay:state', lastState) }
}

function registerHotkeys() {
  const failed = []
  for (const h of HOTKEYS) {
    const ok = globalShortcut.register(h.accelerator, () => {
      if (h.action === 'toggle-overlay') toggleOverlay()
      else sendToApp('desktop:action', { type: h.action })
    })
    if (!ok) failed.push(h.accelerator) // another program already uses this shortcut
  }
  if (failed.length) sendToApp('desktop:action', { type: 'notice', text: 'These shortcuts are used by another program: ' + failed.join(', ') })
}

function setupMedia() {
  const ses = session.defaultSession
  // Allow the microphone and screen capture, but only for NOVA's own address.
  ses.setPermissionRequestHandler((wc, permission, cb) => {
    cb(['media', 'display-capture'].includes(permission) && isInternal(wc.getURL(), appUrl))
  })
  // Meeting audio asks for the whole screen plus what Windows is playing: no picker, as before.
  // Sharing the screen to be read opens NOVA's own picker, so one window can be chosen instead of the whole screen.
  ses.setDisplayMediaRequestHandler(async (request, cb) => {
    try {
      if (request && request.audioRequested) {
        const sources = await desktopCapturer.getSources({ types: ['screen'] })
        if (!sources.length) { cb({}); return }
        cb({ video: sources[0], audio: 'loopback' })
        return
      }
      const chosen = await chooseSource()
      cb(chosen ? { video: chosen } : {}) // cancelled: the web app is told, and carries on as it was
    } catch { cb({}) }
  }, { useSystemPicker: false })
}

function pictureOf(img, type) {
  try {
    if (!img || (img.isEmpty && img.isEmpty())) return ''
    return type === 'png' ? img.toDataURL() : 'data:image/jpeg;base64,' + img.toJPEG(70).toString('base64')
  } catch { return '' }
}

// Opens the picker with every window and screen (except NOVA's own) and waits for a choice. Resolves with the source, or null.
async function chooseSource() {
  if (picker) picker.finish(null)
  const own = [mainWin, overlay].filter(w => w && !w.isDestroyed() && typeof w.getMediaSourceId === 'function').map(w => w.getMediaSourceId())
  const raw = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true })
  const ordered = orderSources(raw, own)
  if (!ordered.length) return null
  return new Promise(resolve => {
    const win = new BrowserWindow({
      width: 780, height: 580, minWidth: 520, minHeight: 420, title: 'Choose what to share', show: false, alwaysOnTop: true,
      autoHideMenuBar: true, minimizable: false, maximizable: false, backgroundColor: '#0b0f1a',
      webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
    })
    const byId = new Map(ordered.map(s => [String(s.id), s]))
    let done = false
    const finish = source => {
      if (done) return
      done = true
      if (picker && picker.win === win) picker = null
      if (!win.isDestroyed()) win.close()
      resolve(source)
    }
    picker = { win, byId, finish }
    win.setMenuBarVisibility(false)
    win.on('closed', () => finish(null))
    win.webContents.on('did-finish-load', () => win.webContents.send('picker:sources', ordered.map(s => pickerEntry(s, pictureOf(s.thumbnail), pictureOf(s.appIcon, 'png')))))
    win.once('ready-to-show', () => win.show())
    win.loadFile(path.join(__dirname, 'picker.html'))
  })
}

// Brings NOVA's window to the front (a hotkey press allows this), so the frozen screen can be drawn on.
function bringMainForward() {
  if (!mainWin || mainWin.isDestroyed()) return
  backgroundBeforeSnip = mainWin.isMinimized() || !mainWin.isFocused()
  if (mainWin.isMinimized()) mainWin.restore()
  mainWin.show()
  mainWin.setAlwaysOnTop(true); mainWin.focus(); mainWin.setAlwaysOnTop(false)
}

function setupIpc() {
  ipcMain.on('app:overlay-state', (e, s) => {
    if (!mainWin || e.sender !== mainWin.webContents) return
    lastState = cleanOverlayState(s)
    if (overlay && !overlay.isDestroyed()) overlay.webContents.send('overlay:state', lastState)
  })
  ipcMain.on('overlay:action', (e, a) => {
    if (!overlay || e.sender !== overlay.webContents) return
    const clean = cleanOverlayAction(a)
    if (clean) sendToApp('desktop:action', clean)
  })
  ipcMain.on('overlay:ignore', (e, v) => {
    if (overlay && !overlay.isDestroyed() && e.sender === overlay.webContents) overlay.setIgnoreMouseEvents(Boolean(v), { forward: true })
  })
  ipcMain.on('picker:choose', (e, id) => {
    if (!picker || e.sender !== picker.win.webContents) return
    picker.finish(picker.byId.get(String(id)) || null)
  })
  ipcMain.on('picker:cancel', e => { if (picker && e.sender === picker.win.webContents) picker.finish(null) })
  ipcMain.on('app:focus', e => { if (mainWin && e.sender === mainWin.webContents) bringMainForward() })
  ipcMain.on('app:release', e => {
    if (!mainWin || e.sender !== mainWin.webContents || !backgroundBeforeSnip) return
    backgroundBeforeSnip = false
    mainWin.minimize() // back to the window you were using
  })
  ipcMain.on('app:show-overlay', e => {
    if (!mainWin || e.sender !== mainWin.webContents) return
    if (!overlay || overlay.isDestroyed()) createOverlay()
    if (!overlay.isVisible()) { overlay.showInactive(); overlay.webContents.send('overlay:state', lastState) }
  })
  ipcMain.on('overlay:hide', e => { if (overlay && !overlay.isDestroyed() && e.sender === overlay.webContents) overlay.hide() })
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus() } })
  app.whenReady().then(() => {
    appUrl = loadUrl()
    setupMedia(); setupIpc(); createMain(); registerHotkeys()
  })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => app.quit())
}

module.exports = { loadUrl }
