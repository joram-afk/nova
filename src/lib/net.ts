// Turns the browser's technical network errors into plain words.
const NETWORK = /failed to fetch|networkerror|network request failed|load failed|fetch failed|could not reach its server|dynamically imported module|importing a module script failed/i
export const OFFLINE_TEXT = 'You are offline. Check your internet connection and try again.'
export const UNREACHABLE_TEXT = 'JC AI cannot be reached right now. Please try again in a moment.'
export const isNetworkError = (m: string) => NETWORK.test(m)
export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false
export function friendly(m: string): string {
  if (!isNetworkError(m)) return m
  return isOffline() ? OFFLINE_TEXT : UNREACHABLE_TEXT
}
