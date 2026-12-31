// Settings that belong to this device rather than the account, and the things they switch on.
export const getPref = (k: string) => { try { return localStorage.getItem(`jc.${k}`) ?? '' } catch { return '' } }
export const setPref = (k: string, v: string) => { try { localStorage.setItem(`jc.${k}`, v) } catch { /* lasts until reload */ } }

// Chrome offers installation through an event that has to be caught when it fires.
let offer: any = null
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e })
export async function installApp(): Promise<string> {
  if (!offer) return 'Open your browser menu and choose “Add to Home screen” or “Install app”. It may already be installed.'
  offer.prompt(); offer = null
  return ''
}

export async function allowNotifications(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false
  return (await Notification.requestPermission()) === 'granted'
}
// Only when the person is looking at something else.
export async function notifyAnswer(text: string) {
  if (getPref('notify') !== 'on' || typeof document === 'undefined' || !document.hidden) return
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  const options = { body: text.replace(/[#*`_]/g, '').slice(0, 120), icon: '/icon.png' }
  try {
    const worker = await navigator.serviceWorker?.getRegistration()
    if (worker) await worker.showNotification('JC AI has answered', options); else new Notification('JC AI has answered', options)
  } catch { /* this browser does not allow it */ }
}

// A gentle reminder after the chosen number of minutes on screen.
export function watchBreaks(remind: (minutes: number) => void): () => void {
  let seen = 0
  const timer = setInterval(() => {
    const every = Number(getPref('break'))
    if (!every || document.hidden) return
    if (++seen >= every) { seen = 0; remind(every) }
  }, 60_000)
  return () => clearInterval(timer)
}
