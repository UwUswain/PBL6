"""Makes an inference-only copy of a training checkpoint, with a manifest that traces it back to the source.

    python scripts/package_weights.py <checkpoint.pth> <output folder>

The source is only read. An existing copy is never overwritten. Both files stay out of git (experiments/runs/ is ignored).
"""

import hashlib
import json
from pathlib import Path
import sys

import torch


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def weights_fingerprint(state: dict) -> str:
    """Hash of every tensor's name, type, shape and values: the same for the same weights, however they are stored."""
    digest = hashlib.sha256()
    for name in sorted(state):
        tensor = state[name].detach().cpu().contiguous()
        digest.update(f"{name}|{tensor.dtype}|{tuple(tensor.shape)}|".encode())
        digest.update(tensor.numpy().tobytes())
    return digest.hexdigest()


def package(source: Path, out_dir: Path) -> dict:
    target, manifest_path = out_dir / "weights.pth", out_dir / "manifest.json"
    if target.exists() or manifest_path.exists():
        raise FileExistsError(f"{out_dir} already holds packaged weights")
    checkpoint = torch.load(source, map_location="cpu", weights_only=True)
    state = checkpoint["model_state_dict"]
    broken = [k for k, v in state.items() if v.is_floating_point() and not v.isfinite().all()]
    if broken:
        raise ValueError(f"NaN or Inf in {broken[:3]}")
    out_dir.mkdir(parents=True, exist_ok=True)
    torch.save({"model_state_dict": {k: v.clone() for k, v in state.items()}}, target)
    fingerprint = weights_fingerprint(state)
    if weights_fingerprint(torch.load(target, map_location="cpu", weights_only=True)["model_state_dict"]) != fingerprint:
        target.unlink()
        raise RuntimeError("The copy does not hold the same weights")
    manifest = {
        "source": {"path": source.as_posix(), "sha256": sha256_file(source), "size_bytes": source.stat().st_size},
        "artifact": {"path": target.as_posix(), "sha256": sha256_file(target), "size_bytes": target.stat().st_size},
        "weights_fingerprint": fingerprint,
        "epoch": checkpoint.get("epoch"),
        "best_dice": checkpoint.get("best_dice"),
        "run_manifest": checkpoint.get("run_manifest"),  # code version, libraries, training and validation case IDs
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    result = package(Path(sys.argv[1]), Path(sys.argv[2]))
    print(json.dumps({k: v for k, v in result.items() if k != "run_manifest"}, indent=2))
