"""Self-check of storage.send_mask: the file a doctor downloads. Run: docker compose exec -T api python - < backend/check_mask_download.py"""
import asyncio
import gzip
from pathlib import Path
import tempfile

import nibabel as nib
import numpy as np

from app.storage import send_mask


def body(response) -> bytes:
    """What a client receives, through the real ASGI interface."""
    parts = []

    async def send(message):
        parts.append(message.get("body", b""))
    asyncio.run(response({"type": "http", "method": "GET", "headers": []}, None, send))
    return b"".join(parts)


with tempfile.TemporaryDirectory() as tmp:
    voxels = np.zeros((9, 8, 7), np.uint8)
    voxels[2:5, 3:6, 4] = 1
    affine = np.array([[-2, .1, 0, 9], [.1, 2, .2, -8], [0, -.2, 5, 7], [0, 0, 0, 1.]])  # tilted, left-handed, uneven spacing
    for suffix in (".nii", ".nii.gz"):  # a doctor's edit, an AI result
        stored, sent = Path(tmp, "stored" + suffix), Path(tmp, "sent.nii.gz")
        nib.save(nib.Nifti1Image(voxels, affine), str(stored))
        before = stored.read_bytes()
        response = send_mask(str(stored), "mask_v2.nii.gz")
        sent.write_bytes(body(response))
        assert sent.read_bytes()[:2] == b"\x1f\x8b", f"{suffix}: not gzip"
        assert gzip.decompress(sent.read_bytes()) == (before if suffix == ".nii" else gzip.decompress(before)), f"{suffix}: content changed"
        assert stored.read_bytes() == before, f"{suffix}: the stored file changed"
        assert response.headers["content-disposition"] == 'attachment; filename="mask_v2.nii.gz"'
        a, b = nib.load(str(stored)), nib.load(str(sent))
        assert a.shape == b.shape and np.array_equal(a.affine, b.affine) and np.array_equal(a.dataobj, b.dataobj)
print("check_mask_download: all passed")
