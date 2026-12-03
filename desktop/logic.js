// Pure helpers for the desktop shell. No Electron imports, so they can be tested with plain Node.
const DEFAULT_URL = 'https://nova-copilot.vercel.app'

const HOTKEYS = [
  { accelerator: 'CommandOrControl+Shift+Space', action: 'toggle-overlay' },
  { accelerator: 'CommandOrControl+Shift+A', action: 'ask' },
  { accelerator: 'CommandOrControl+Shift+S', action: 'screen' },
  { accelerator: 'CommandOrControl+Shift+L', action: 'listen' },
  { accelerator: 'CommandOrControl+Alt+R', action: 'snip' } // drag a box around part of the shared screen
]

// Accept "nova-copilot.vercel.app" or a full address. Only http(s) is allowed.
function normalizeUrl(input) {
  const raw = String(input || '').trim()
  if (!raw) return DEFAULT_URL
  if (/^(javascript|data|file|vbscript|blob|about):/i.test(raw)) return null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && !/^https?:\/\//i.test(raw)) return null
  const withScheme = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw
  try {
    const u = new URL(withScheme)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return u.origin
  } catch { return null }
}

// Keep only what the overlay needs, and cap sizes so a huge AI answer cannot freeze it.
function cleanOverlayState(s) {
  const o = s && typeof s === 'object' ? s : {}
  return {
    text: String(o.text || '').slice(0, 4000),
    listening: Boolean(o.listening),
    capturing: Boolean(o.capturing),
    busy: Boolean(o.busy),
    title: String(o.title || '').slice(0, 120)
  }
}

// Only these actions may travel from the overlay to the web app.
const OVERLAY_ACTIONS = new Set(['ask', 'screen', 'listen', 'note', 'snip'])
function cleanOverlayAction(a) {
  if (!a || typeof a !== 'object' || !OVERLAY_ACTIONS.has(a.type)) return null
  return a.type === 'note' ? { type: 'note', text: String(a.text || '').trim().slice(0, 2000) } : { type: a.type }
}

// Only allow the app's own address inside the main window; everything else opens in the normal browser.
function isInternal(target, appUrl) {
  try { return new URL(target).origin === new URL(appUrl).origin } catch { return false }
}

// The list shown when choosing what to share: windows first (by name), then whole screens.
// NOVA's own windows are left out so it never reads itself, and so are windows with no title (hidden helper windows).
function orderSources(list, ownIds = []) {
  const own = new Set(ownIds)
  const clean = (Array.isArray(list) ? list : []).filter(s => s && typeof s.id === 'string' && !own.has(s.id))
  const windows = clean.filter(s => s.id.startsWith('window:') && String(s.name || '').trim())
  const screens = clean.filter(s => s.id.startsWith('screen:'))
  windows.sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' }))
  return [...windows, ...screens].slice(0, 60)
}

// What the picker window is told about one source. Pictures are passed in already turned into data addresses.
function pickerEntry(s, thumb, icon) {
  return { id: String(s.id), kind: String(s.id).startsWith('screen:') ? 'screen' : 'window', name: String(s.name || '').trim().slice(0, 120), thumb: thumb || '', icon: icon || '' }
}

module.exports = { DEFAULT_URL, HOTKEYS, normalizeUrl, cleanOverlayState, cleanOverlayAction, isInternal, orderSources, pickerEntry }
