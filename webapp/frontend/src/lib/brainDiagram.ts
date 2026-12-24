// Hand-drawn schematic of the brain for the patient "Explore the brain" page. Drawn freehand as simple curves by the team,
// not traced from any atlas, scan or picture, so it carries no third-party licence. Not to anatomical scale.
// Front of the head is on the left in both views. Lobes are clipped to the cerebrum outline; the dividing lines are rough.
export const REGIONS = ['frontal', 'parietal', 'temporal', 'occipital', 'cerebellum', 'brainstem'] as const
export type BrainRegion = (typeof REGIONS)[number]
export type BrainView = 'lateral' | 'medial'

interface View {
  cerebrum: string  // outline that clips the four lobes
  lobes: Partial<Record<BrainRegion, string>>  // drawn inside the cerebrum outline
  below: Partial<Record<BrainRegion, string>>  // drawn under the cerebrum (lateral) or over it (medial)
  belowFirst: boolean
  decor: string[]  // filled shapes that are not an area to pick (the corpus callosum)
  lines: string[]  // grooves drawn over the lobes (lateral fissure, calcarine sulcus)
  labels: Record<BrainRegion, [number, number]>
}

export const WIDTH = 400, HEIGHT = 300

export const VIEWS: Record<BrainView, View> = {
  lateral: {
    cerebrum: 'M62 140C50 95 80 55 130 42C180 30 250 30 298 50C340 68 360 110 350 150C344 176 326 192 300 198C280 203 262 206 248 210C230 222 205 228 178 226C145 223 118 212 104 196C98 189 98 182 100 176C88 176 72 162 62 140Z',
    lobes: {
      frontal: 'M0 0H207C200 70 185 110 172 152C150 158 125 164 100 172C90 178 80 190 70 300H0Z',
      parietal: 'M207 0H302C296 90 300 140 296 192C292 165 280 150 262 140C235 142 200 148 172 152C185 110 200 70 207 0Z',
      temporal: 'M70 300C80 190 90 178 100 172C125 164 150 158 172 152C200 148 235 142 262 140C280 150 292 165 296 192L300 300Z',
      occipital: 'M302 0H400V300H300L296 192C300 140 296 90 302 0Z',
    },
    below: {
      brainstem: 'M213 205C230 204 250 207 256 214L259 258C259 274 253 290 249 298H227C229 280 229 262 225 245C221 230 214 216 213 205Z',
      cerebellum: 'M258 203C276 193 332 192 347 211C359 229 346 255 312 260C282 264 258 252 252 234C249 222 252 210 258 203Z',
    },
    belowFirst: true,
    decor: [],
    lines: ['M100 174C140 162 200 150 262 140'],
    labels: { frontal: [118, 108], parietal: [250, 92], temporal: [190, 192], occipital: [322, 128], cerebellum: [310, 236], brainstem: [239, 278] },
  },
  medial: {
    cerebrum: 'M55 150C40 105 65 55 125 42C175 30 245 30 295 50C340 70 358 115 348 155C340 185 315 200 285 202L150 205C110 205 70 185 55 150Z',
    lobes: {
      frontal: 'M0 0H205C200 50 192 88 186 108L140 125L120 300H0Z',
      parietal: 'M205 0H300C291 70 276 120 263 150L232 116L186 108C192 88 200 50 205 0Z',
      temporal: 'M120 300L124 176C160 166 222 166 264 176L270 300Z',
      occipital: 'M300 0H400V300H270L263 150C276 120 291 70 300 0Z',
    },
    below: {
      cerebellum: 'M252 200C272 190 336 194 346 215C353 238 336 260 301 262C273 263 253 248 249 228C248 214 249 205 252 200Z',
      brainstem: 'M204 160C220 157 240 160 246 170L251 250C251 270 246 290 241 298H219C221 280 221 262 217 240C213 210 205 182 204 160Z',
    },
    belowFirst: false,
    decor: ['M140 120C172 94 250 94 281 120C289 128 286 141 276 141C255 126 176 121 151 139C141 143 132 131 140 120Z'],
    lines: ['M282 146C300 140 322 140 344 146'],
    labels: { frontal: [100, 95], parietal: [242, 72], temporal: [160, 191], occipital: [318, 112], cerebellum: [305, 234], brainstem: [229, 262] },
  },
}
