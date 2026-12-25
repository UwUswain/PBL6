import type { MaskStats, Region } from './api'

/** Regions named under a version (at least 15% of the lesion, at most 3) and whether their names can be trusted.
 *  fit is null when no name is shown; a missing atlas fit is not reported as a low one. */
export function topRegions(s: MaskStats): { top: Region[]; fit: 'ok' | 'low' | 'missing' | null } {
  const top = (s.regions ?? []).filter((r) => r.region && r.share >= 0.15).slice(0, 3)
  return { top, fit: !top.length ? null : s.atlas_fit == null ? 'missing' : s.atlas_fit < 0.8 ? 'low' : 'ok' }
}
