/** Colours each person picks for this browser. index.css reads data-palette and data-mode on <html>. */
export const CHOICES = { palette: ['medical', 'teal', 'red', 'graphite'], mode: ['auto', 'light', 'dark'] } as const
export type Setting = keyof typeof CHOICES

export function setTheme(key: Setting, value: string) {
  document.documentElement.dataset[key] = value
  try { localStorage.setItem(`theme-${key}`, value) } catch { /* not persisted */ }
}

/** Before the first render, so the page never flashes in the wrong colours. */
export function applySavedTheme() {
  for (const key of ['palette', 'mode'] as const) {
    let saved: string | null = null
    try { saved = localStorage.getItem(`theme-${key}`) } catch { /* storage blocked: use the default */ }
    document.documentElement.dataset[key] = CHOICES[key].find((v) => v === saved) ?? CHOICES[key][0]
  }
}
