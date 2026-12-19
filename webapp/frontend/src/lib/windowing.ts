export interface Range { min: number; max: number }

/**
 * Intensity range between two percentiles (0–100) of the non-zero voxels, in scaled units (value * slope + inter).
 * MRI has no absolute intensity scale, so presets come from the image itself rather than fixed numbers.
 */
export function percentileRange(img: ArrayLike<number>, lo: number, hi: number, slope = 1, inter = 0, maxSamples = 1_000_000): Range | null {
  if (!slope || !Number.isFinite(slope)) slope = 1  // NIfTI: scl_slope 0 or NaN means unscaled
  if (!Number.isFinite(inter)) inter = 0
  const step = Math.max(1, Math.ceil(img.length / maxSamples))  // shortcut: strided sample on big volumes, fine for a display window
  const values: number[] = []
  for (let i = 0; i < img.length; i += step) {
    const v = img[i]
    if (v !== 0 && Number.isFinite(v)) values.push(v * slope + inter)
  }
  if (!values.length) return null
  const sorted = Float64Array.from(values).sort()
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))))]
  return { min: at(lo), max: at(hi) }
}

/** Window width and level (centre) of a display range. */
export const toWL = ({ min, max }: Range) => ({ w: max - min, l: (min + max) / 2 })
