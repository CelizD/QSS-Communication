/** Registra el service worker (solo en producción; en desarrollo estorba al recargar). */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => undefined)
  })
}

function readParam(name: string): string | null {
  if (typeof window === 'undefined') return null
  return new URLSearchParams(window.location.search).get(name)
}

export function clearEntryParams(...names: string[]): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (!names.some((name) => url.searchParams.has(name))) return
  for (const name of names) url.searchParams.delete(name)
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

export function readOpenParam<T extends string>(allowed: readonly T[]): T | null {
  const value = readParam('open')
  return value && (allowed as readonly string[]).includes(value) ? value as T : null
}

export function readVerifyParam(): string | null {
  const value = readParam('verify')
  return value && /^[0-9A-Fa-f]{16}$/.test(value) ? value.toUpperCase() : null
}

export function readBillingParam(): 'success' | 'cancel' | null {
  const value = readParam('billing')
  return value === 'success' || value === 'cancel' ? value : null
}
