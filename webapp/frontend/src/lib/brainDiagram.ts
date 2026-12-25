// The two pictures of the patient "Explore the brain" page, built from the CerebrA atlas by tools/brain_cerebra.py
// (see that file for the source, licence and method). Front of the head is on the left in both views.
import DATA from '../content/brain_cerebra.json' with { type: 'json' }  // attribute lets Node run the self-check

export const REGIONS = ['frontal', 'parietal', 'temporal', 'occipital', 'cerebellum', 'brainstem'] as const
export type BrainRegion = (typeof REGIONS)[number]
export type BrainView = 'lateral' | 'medial'

interface View {
  areas: Record<BrainRegion, string>  // SVG path data of each area
  other: string  // grey parts that are not an area to pick (cingulate, insula, deep grey matter, ventricles)
  labels: Record<BrainRegion, [number, number]>  // where each area's number sits, well inside the area
}

export const WIDTH: number = DATA.width, HEIGHT: number = DATA.height
export const VIEWS = DATA.views as unknown as Record<BrainView, View>
