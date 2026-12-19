"""Stub stack only: the real worker, but the model is replaced by a fixed blob. No GPU, no weights, no inference."""
import sys, time; sys.path.insert(0, "/srv/worker")
from pathlib import Path
import nibabel as nib, numpy as np
import worker
from web.inference import lesion_stats, midline_x


def predict(paths, cfg):
    ref = nib.load(str(paths["dwi"])); d = np.asarray(ref.dataobj); time.sleep(2)
    m = np.zeros(d.shape[:3], np.uint8); c = [n // 2 for n in m.shape]; m[c[0]-8:c[0]-3, c[1]-3:c[1]+3, c[2]-2:c[2]+2] = 1
    z = tuple(float(x) for x in ref.header.get_zooms()[:3]); mx = midline_x(d > 0, ref.affine)
    return nib.Nifti1Image(m, ref.affine), {**lesion_stats(m, ref.affine, z, mx), "midline_x": mx, "voxel_spacing_mm": z, "shape": list(m.shape), "device": "stub"}


worker.predict = predict
worker.checkpoint_paths = lambda cfg: [Path(__file__)]  # every model counts as available: no weights needed on this stack
worker.main()
