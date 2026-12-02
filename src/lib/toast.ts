// Notifications: green for good news, red for problems, purple for information.
export type ToastKind = 'good' | 'bad' | 'info'

// How long a notification stays: good news is brief, problems stay longer, and longer messages stay longer still.
export function toastMs(kind: ToastKind, text: string): number {
  const base = kind === 'good' ? 3000 : kind === 'info' ? 5500 : 7500
  return Math.min(12000, base + String(text).length * 30)
}

// Add a notification to the list: the same message is not shown twice, and at most `max` are visible.
export function nextToasts<T extends { text: string }>(list: T[], add: T, max = 3): T[] {
  return [...list.filter(t => t.text !== add.text), add].slice(-max)
}
