// Self-check for brainDiagram.ts. Run: node src/lib/brainDiagram.check.ts  (Node >= 23 runs TypeScript directly)
import { HEIGHT, REGIONS, VIEWS, WIDTH } from './brainDiagram.ts'

// Our paths are "M x y x y ... Z" loops only (tools/brain_cerebra.py); nonzero winding, like the SVG default fill rule.
function inside(d: string, px: number, py: number) {
  let wind = 0
  for (const loop of d.split('M').filter(Boolean)) {
    const n = loop.replace('Z', '').trim().split(/\s+/).map(Number), pts: [number, number][] = []
    for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]])
    pts.forEach(([x1, y1], i) => {
      const [x2, y2] = pts[(i + 1) % pts.length]
      const cross = (x2 - x1) * (py - y1) - (px - x1) * (y2 - y1)
      if (y1 <= py && y2 > py && cross > 0) wind++
      else if (y1 > py && y2 <= py && cross < 0) wind--
    })
  }
  return wind !== 0
}

for (const [name, v] of Object.entries(VIEWS)) {
  for (const r of REGIONS) {
    if (!/^M[\d. -]+Z/.test(v.areas[r] ?? '')) throw new Error(`${name}: no picture of ${r}`)
    const [x, y] = v.labels[r]
    if (!(x > 0 && x < WIDTH && y > 0 && y < HEIGHT)) throw new Error(`${name}: number of ${r} outside the picture`)
    if (!inside(v.areas[r], x, y)) throw new Error(`${name}: number of ${r} is not on its area`)
    for (const o of REGIONS) if (o !== r && inside(v.areas[o], x, y)) throw new Error(`${name}: number of ${r} sits on ${o}`)
  }
  if (inside(v.areas.frontal, 1, 1)) throw new Error(`${name}: the corner of the picture counts as inside`)
}
console.log('brainDiagram.check OK')
