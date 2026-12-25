"""Builds src/content/brain_cerebra.json: the two pictures of the patient "Explore the brain" page, from the CerebrA atlas.

Source (not committed, download it first):
  https://templateflow.s3.amazonaws.com/tpl-MNI152NLin2009cSym/tpl-MNI152NLin2009cSym_atlas-CerebrA_res-1_dseg.nii.gz
  https://templateflow.s3.amazonaws.com/tpl-MNI152NLin2009cSym/tpl-MNI152NLin2009cSym_atlas-CerebrA_dseg.tsv
CerebrA (Manera, Dadar, Fonov, Collins 2020; doi:10.12751/g-node.be5e62) is CC0 1.0 and built from the Mindboggle-101
labels (Klein & Tourville 2012), which are CC BY 4.0: the page credits both.

Usage: python tools/brain_cerebra.py <dseg.nii.gz> <dseg.tsv> [out.json]   (numpy, nibabel, scipy; CPU only, ~100 MB)

Side view: left hemisphere seen from the left. Inner side: right hemisphere seen from the midline. Front is on the left in
both. Each pixel shows the first labelled voxel along the line of sight. Labels are grouped into the six areas of the page
with FreeSurfer's lobe convention; cingulate, insula, deep grey matter and ventricles are drawn grey ("other").
"""
import csv, json, sys
import numpy as np, nibabel as nib
from scipy import ndimage

AREAS = {
    'frontal': ['Superior Frontal', 'Rostral Middle Frontal', 'Caudal Middle Frontal', 'Pars Opercularis', 'Pars Triangularis',
                'Pars Orbitalis', 'Lateral Orbitofrontal', 'Medial Orbitofrontal', 'Precentral', 'Paracentral'],
    'parietal': ['Postcentral', 'Superior Parietal', 'Inferior Parietal', 'Supramarginal', 'Precuneus'],
    'temporal': ['Superior Temporal', 'Middle Temporal', 'Inferior temporal', 'Transverse Temporal', 'Fusiform', 'Parahippocampal', 'Entorhinal'],
    'occipital': ['Lateral Occipital', 'Lingual', 'Cuneus', 'Pericalcarine'],
    'cerebellum': ['Cerebellum Gray Matter', 'Cerebellum White Matter', 'Vermal lobules I-V', 'Vermal lobules VI-VII', 'Vermal lobules VIII-X'],
    'brainstem': ['Brainstem'],
}
ORDER = list(AREAS) + ['other']
SEE_THROUGH = {'Inferior Lateral Ventricle', 'Fourth Ventricle', 'Optic Chiasm'}
MIDLINE = {'cerebellum', 'brainstem'}  # shown in both views whatever their hemisphere
WIDTH, HEIGHT, MARGIN, BOTTOM = 400, 300, 6, 30  # SVG units; BOTTOM leaves room for the front/back words
ZOOM, SIGMA, MIN_PX, MIN_OTHER_PX, TOLERANCE = 3, 4.0, 60, 150, 0.25


def load(nii, tsv):
    img = nib.as_closest_canonical(nib.load(nii))
    lab = np.asarray(img.dataobj).astype(np.int16)
    area, hemi, seen = np.zeros(lab.max() + 1, np.int8), {}, set()
    for r in csv.DictReader(open(tsv, encoding='utf-8'), delimiter='\t'):
        i, name = int(r['index']), r['name'].strip()
        hemi[i] = r['hemisphere']
        if name in SEE_THROUGH:
            continue
        a = next((k for k, v in AREAS.items() if name in v), 'other')
        area[i] = ORDER.index(a) + 1
        seen.add(name)
    missing = {n for v in AREAS.values() for n in v} - seen
    assert not missing, f'label names not in the atlas: {missing}'
    return img, lab, area, hemi


def project(img, lab, area, hemi, view):
    """2D map of area numbers, rows top to bottom, columns front to back."""
    x_mm = nib.affines.apply_affine(img.affine, np.c_[np.arange(lab.shape[0]), np.zeros((lab.shape[0], 2))])[:, 0]
    want = 'L' if view == 'lateral' else 'R'
    keep = np.zeros(lab.max() + 1, bool)
    for i, h in hemi.items():
        keep[i] = bool(area[i]) and (h == want or ORDER[area[i] - 1] in MIDLINE)
    xs = np.where(x_mm < 0)[0] if view == 'lateral' else np.where(x_mm >= 0)[0]  # ascending x: far left -> midline, midline -> far right
    sub = lab[xs]
    ok = keep[sub]
    first = np.take_along_axis(sub, ok.argmax(0)[None], 0)[0]
    g = np.where(ok.any(0), area[first], 0)  # (y, z)
    return g.T[::-1, ::-1]


def tidy(g):
    """Unlabelled white matter inside the brain becomes 'other'; specks go to the nearest area; blurred one-hot at ZOOM keeps areas gap-free."""
    other = ORDER.index('other') + 1
    g = np.where(ndimage.binary_fill_holes(ndimage.binary_closing(g > 0, iterations=3)) & (g == 0), other, g)
    out = np.zeros_like(g)
    for k in range(1, len(ORDER) + 1):
        m = ndimage.binary_opening(ndimage.binary_closing(g == k, iterations=2), iterations=1)
        cc, n = ndimage.label(m)
        sizes = ndimage.sum(m, cc, range(1, n + 1)) if n else []
        for j, size in enumerate(sizes, 1):  # an area is one piece per view: slivers seen through gaps go to their neighbour
            if size >= (MIN_OTHER_PX if k == other else max(MIN_PX, 0.2 * max(sizes))):
                out[(cc == j) & (out == 0)] = k
    near = ndimage.distance_transform_edt(out == 0, return_distances=False, return_indices=True)
    out = np.where((out == 0) & ndimage.binary_fill_holes(out > 0), out[tuple(near)], out)
    stack = [ndimage.gaussian_filter(ndimage.zoom((out == k).astype(np.float32), ZOOM, order=0), SIGMA) for k in range(len(ORDER) + 1)]
    return np.argmax(np.stack(stack), 0).astype(np.int8)


def loops(mask):
    """Closed pixel-boundary loops of a mask, inside on the right, so holes run the other way (nonzero fill works)."""
    m = np.pad(mask, 1)
    nxt = {}
    for y, x in zip(*np.nonzero(m)):
        if not m[y - 1, x]: nxt.setdefault((x, y), []).append((x + 1, y))
        if not m[y, x + 1]: nxt.setdefault((x + 1, y), []).append((x + 1, y + 1))
        if not m[y + 1, x]: nxt.setdefault((x + 1, y + 1), []).append((x, y + 1))
        if not m[y, x - 1]: nxt.setdefault((x, y + 1), []).append((x, y))
    out = []
    while nxt:
        start = cur = next(iter(nxt))
        pts = [start]
        while True:
            step = nxt[cur].pop()
            if not nxt[cur]:
                del nxt[cur]
            cur = step
            if cur == start:
                break
            pts.append(cur)
        out.append(np.array(pts, float) - 1)
    return out


def chaikin(p, it=2):
    for _ in range(it):
        q = np.roll(p, -1, 0)
        p = np.stack([0.75 * p + 0.25 * q, 0.25 * p + 0.75 * q], 1).reshape(-1, 2)
    return p


def simplify(p, tol):
    """Ramer-Douglas-Peucker on a closed loop (split at the two farthest-apart points)."""
    def rdp(a):
        if len(a) < 3:
            return a
        d = a[-1] - a[0]
        n = np.hypot(*d) or 1.0
        v = a[1:-1] - a[0]
        dist = np.abs(d[0] * v[:, 1] - d[1] * v[:, 0]) / n
        i = int(np.argmax(dist)) + 1
        return np.vstack([rdp(a[:i + 1])[:-1], rdp(a[i:])]) if dist[i - 1] > tol else a[[0, -1]]
    j = int(np.argmax(np.hypot(*(p - p[0]).T)))
    return np.vstack([rdp(p[:j + 1])[:-1], rdp(np.vstack([p[j:], p[:1]]))[:-1]])


def svg_path(mask, scale, ox, oy):
    parts = []
    for p in loops(mask):
        if len(p) < 12:
            continue
        p = simplify(chaikin(p), TOLERANCE * ZOOM) * scale + [ox, oy]
        if len(p) >= 4:
            parts.append('M' + ' '.join(f'{x:.1f} {y:.1f}' for x, y in p) + 'Z')
    return ''.join(parts)


def build(nii, tsv):
    img, lab, area, hemi = load(nii, tsv)
    maps = {v: tidy(project(img, lab, area, hemi, v)) for v in ('lateral', 'medial')}
    rows, cols = np.nonzero(np.any(np.stack([m > 0 for m in maps.values()]), 0))  # one crop for both views: same scale
    r0, r1, c0, c1 = rows.min(), rows.max() + 1, cols.min(), cols.max() + 1
    scale = min((WIDTH - 2 * MARGIN) / (c1 - c0), (HEIGHT - MARGIN - BOTTOM) / (r1 - r0))
    ox, oy = (WIDTH - (c1 - c0) * scale) / 2, MARGIN
    views = {}
    for v, m in maps.items():
        m = m[r0:r1, c0:c1]
        present = {ORDER[k - 1] for k in np.unique(m) if k}
        assert set(AREAS) <= present, f'{v}: missing {set(AREAS) - present}'
        entry = {'areas': {}, 'labels': {}, 'other': svg_path(m == len(ORDER), scale, ox, oy)}
        for k, name in enumerate(AREAS, 1):
            entry['areas'][name] = svg_path(m == k, scale, ox, oy)
            cc, n = ndimage.label(m == k)
            big = cc == 1 + int(np.argmax(ndimage.sum(m == k, cc, range(1, n + 1))))
            y, x = np.unravel_index(np.argmax(ndimage.distance_transform_edt(big)), big.shape)  # deepest point: the number sits well inside
            entry['labels'][name] = [round(ox + (x + 0.5) * scale, 1), round(oy + (y + 0.5) * scale, 1)]
        views[v] = entry
    return {'source': 'CerebrA atlas (Manera et al. 2020, CC0 1.0), from Mindboggle-101 labels (Klein & Tourville 2012, CC BY 4.0); '
                      'grouped into six areas and projected to 2D by the StrokeLens team with tools/brain_cerebra.py',
            'width': WIDTH, 'height': HEIGHT, 'views': views}


if __name__ == '__main__':
    out = sys.argv[3] if len(sys.argv) > 3 else 'src/content/brain_cerebra.json'
    data = build(sys.argv[1], sys.argv[2])
    json.dump(data, open(out, 'w', encoding='utf-8'), separators=(',', ':'))
    print(out, {v: sum(len(d) for d in e['areas'].values()) + len(e['other']) for v, e in data['views'].items()}, 'chars of path data')
