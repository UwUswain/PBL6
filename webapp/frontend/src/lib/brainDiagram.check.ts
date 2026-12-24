// Self-check for brainDiagram.ts. Run: node src/lib/brainDiagram.check.ts  (Node >= 23 runs TypeScript directly)
import { HEIGHT, REGIONS, VIEWS, WIDTH } from './brainDiagram.ts'

for (const [name, v] of Object.entries(VIEWS)) {
  const drawn = [...Object.keys(v.lobes), ...Object.keys(v.below)].sort()
  if (drawn.join() !== [...REGIONS].sort().join()) throw new Error(`${name}: draws ${drawn.join()}, expected every area once`)
  for (const r of REGIONS) {
    const [x, y] = v.labels[r]
    if (!(x > 0 && x < WIDTH && y > 0 && y < HEIGHT)) throw new Error(`${name}: label of ${r} outside the picture`)
  }
}
console.log('brainDiagram.check OK')
