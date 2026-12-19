"""Shared setup for webapp/backend tests: in-memory SQLite, throw-away JWT keys, a bootstrap admin.

Must be imported before anything from `app`, because app.config reads the environment at import time.
"""

import os
from pathlib import Path
import sys
import tempfile

import nibabel as nib
import numpy as np

BACKEND = Path(__file__).resolve().parent.parent / "webapp" / "backend"
ADMIN_USER, ADMIN_PASS = "admin", "Bootstrap-Pass-1"

os.environ.setdefault("DATABASE_URL", "sqlite://")
os.environ.setdefault("JWT_KEY_DIR", tempfile.mkdtemp(prefix="pbl6_jwt_"))
os.environ.setdefault("DATA_DIR", tempfile.mkdtemp(prefix="pbl6_data_"))
os.environ.setdefault("BOOTSTRAP_ADMIN_USERNAME", ADMIN_USER)
os.environ.setdefault("BOOTSTRAP_ADMIN_PASSWORD", ADMIN_PASS)
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app.db import Base, engine  # noqa: E402
import app.models  # noqa: E402,F401  (registers the tables)

Base.metadata.create_all(engine)


def _volume(kind: str, shape: tuple, spacing: float) -> str:
    """Made-up image with the grid of an ISLES study, so that these tests need no research data."""
    voxels = np.random.default_rng(0).integers(1, 900, shape).astype(np.int16)
    path = Path(os.environ["DATA_DIR"]) / f"sample_{kind}.nii.gz"
    nib.save(nib.Nifti1Image(voxels, np.diag([spacing, spacing, spacing, 1])), path)
    return str(path)


# DWI and ADC share a grid; FLAIR has its own, as in the real data.
DWI, ADC, FLAIR = _volume("dwi", (112, 112, 73), 2), _volume("adc", (112, 112, 73), 2), _volume("flair", (96, 128, 40), 1.5)
