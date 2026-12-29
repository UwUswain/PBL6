/** Address printed as a QR code, which a patient opens on a phone: only a public https name can work there.
 *  PUBLIC_URL (VITE_PUBLIC_URL at build time) wins when valid; otherwise the address this page was opened at.
 *  localhost, plain http and IP addresses give null, so a printout never sends a phone to the wrong machine. */
export function publicOrigin(configured: string | undefined, current: string): string | null {
  for (const candidate of [configured, current]) {
    try {
      const u = new URL(candidate ?? '')
      if (u.protocol === 'https:' && u.hostname.includes('.') && !/^[\d.]+$|^\[/.test(u.hostname)) return u.origin
    } catch { /* missing or not a URL: try the next one */ }
  }
  return null
}

/** path (with its query) on the public origin, or null when there is none. */
export function publicLink(path: string, configured: string | undefined, current: string): string | null {
  const origin = publicOrigin(configured, current)
  return origin && new URL(path, origin).href
}

/** Sign-in page with the username filled in. The username is not a secret; the password never goes in a link. */
export const signInPath = (username: string) => `/login?u=${encodeURIComponent(username)}`
