"""Scores registered models on a labelled test set, one case per step so doctors' jobs never wait for a whole run."""

from datetime import datetime, timezone
from functools import lru_cache
import logging
from pathlib import Path
import re
import statistics
import time

import nibabel as nib
import numpy as np
from sqlalchemy import select
import torch
from monai.metrics import compute_hausdorff_distance

from app.db import SessionLocal
from app.models import Evaluation, EvaluationSet
from src.dataset.parser import get_kfold_splits, parse_isles_dataset
from src.metrics.evaluator import evaluate_isles_case
from src.metrics.lesion import analyze_gt_components, compute_lesion_metrics
from web.inference import ROOT, checkpoint_paths, predict, required_inputs

log = logging.getLogger("worker.evaluate")
HD95_MISS_MM = 100.0  # one mask empty, the other not: same penalty as scripts/evaluate_paired_fold.py
SIZE_BINS = ((0.0, 1.0), (1.0, 10.0), (10.0, float("inf")))  # mL, for missed lesions


@lru_cache  # the test set is fixed while the worker runs
def list_cases(root: str, fold: int | None) -> list[dict]:
    base = ROOT / root
    if fold is not None:
        if not any(base.glob("sub-strokecase*")):
            return []
        cases = get_kfold_splits(parse_isles_dataset(base))[fold][1]
        # The parser substitutes DWI for a missing FLAIR; scoring a FLAIR model on that would be wrong.
        return [{**c, "flair": None if c["flair"] == c["dwi"] else c["flair"]} for c in cases]
    cases = []
    for d in sorted(p for p in base.glob("*") if p.is_dir()):
        files = {k: str(d / f"{k}.nii.gz") if (d / f"{k}.nii.gz").is_file() else None for k in ("dwi", "adc", "flair", "mask")}
        if files["dwi"] and files["mask"]:
            cases.append({"case_id": d.name, **files})
    return cases


def register_sets(config: dict) -> None:
    sets = config.get("evaluation_sets") or {}
    with SessionLocal() as db:
        for name, cfg in sets.items():
            n = len(list_cases(cfg["root"], cfg.get("fold")))
            db.merge(EvaluationSet(name=name, label=cfg.get("label", name), case_count=n))
            log.info("evaluation set %s cases=%d", name, n)
        for entry in db.scalars(select(EvaluationSet).where(EvaluationSet.name.not_in(list(sets)))):
            entry.case_count = 0
        db.commit()


def unseen_checkpoints(model_cfg: dict, fold: int | None) -> list[str]:
    """Checkpoints that did not train on the test cases: on fold k of ISLES only the fold-k one qualifies."""
    paths = [str(p) for p in checkpoint_paths(model_cfg)]
    return paths if fold is None else [p for p in paths if re.search(rf"_fold{fold}_", Path(p).parent.name)]


def score_case(case: dict, model_cfg: dict) -> dict:
    started = time.time()
    mask_img, _ = predict({m: Path(case[m]) for m in ("dwi", "adc", "flair") if case[m]}, model_cfg)
    seconds = time.time() - started
    gt_img = nib.load(case["mask"])
    gt, pred = np.asarray(gt_img.dataobj) > 0, np.asarray(mask_img.dataobj) > 0
    if gt.shape != pred.shape or not np.allclose(gt_img.affine, mask_img.affine, atol=1e-2):
        raise ValueError(f"The label is not on the DWI grid ({gt.shape} vs {pred.shape})")
    zooms = tuple(float(z) for z in mask_img.header.get_zooms()[:3])
    m = evaluate_isles_case(pred, gt, zooms)
    hd95 = 0.0
    if pred.any() != gt.any():
        hd95 = HD95_MISS_MM
    elif gt.any():
        t = [torch.from_numpy(a.astype(np.float32))[None, None] for a in (pred, gt)]
        hd95 = float(compute_hausdorff_distance(*t, percentile=95, spacing=zooms))
    # Same call as R1 (scripts/evaluate_paired_fold.py): FP = predicted lesions with no GT lesion at IoU >= 0.2.
    les = compute_lesion_metrics(pred, gt, iou_threshold=0.2, connectivity=26)
    return {
        "case_id": case["case_id"], "dice": m.dsc, "hd95_mm": hd95, "avd_ml": m.avd_ml, "lesion_f1": m.lesion_f1,
        "pred_ml": m.pred_volume_ml, "gt_ml": m.gt_volume_ml, "seconds": round(seconds, 2),
        "pred_lesions": les["pred_lesion_count"], "gt_lesions": les["gt_lesion_count"], "fp_lesions": les["fp_lesions"],
        "lcd": les["lcd"], "lesion_precision": les["lesion_precision"], "lesion_recall": les["lesion_recall"],
        "lesions": [[round(c["comp_vol_ml"], 4), c["touched_any"]] for c in analyze_gt_components(pred, gt, zooms)],
    }


def summarize(cases: list[dict]) -> dict:
    ok = [c for c in cases if "error" not in c]
    out = {"n": len(ok), "failed": len(cases) - len(ok)}
    if not ok:
        return out
    dice = [c["dice"] for c in ok]
    lesions = [x for c in ok for x in c["lesions"]]
    empty = [c for c in ok if c["gt_ml"] == 0]
    return out | {
        "dice_mean": statistics.fmean(dice), "dice_median": statistics.median(dice), "dice_sd": statistics.pstdev(dice),
        "hd95_mm": statistics.fmean(c["hd95_mm"] for c in ok), "avd_ml": statistics.fmean(c["avd_ml"] for c in ok),
        "lesion_f1": statistics.fmean(c["lesion_f1"] for c in ok),
        "seconds": statistics.median(c["seconds"] for c in ok),  # median: the first case also loads the model
        "missed": [{"from_ml": lo, "to_ml": None if hi == float("inf") else hi,
                    "total": sum(lo <= v < hi for v, _ in lesions),
                    "missed": sum(lo <= v < hi and not hit for v, hit in lesions)} for lo, hi in SIZE_BINS],
        "no_lesion_cases": len(empty), "no_lesion_false_alarms": sum(c["pred_ml"] > 0 for c in empty),
        "worst": [{k: c[k] for k in ("case_id", "dice", "gt_ml", "pred_ml")} for c in sorted(ok, key=lambda c: c["dice"])[:5]],
    }


def step(config: dict) -> bool:
    """Score the next case of the running (else the oldest queued) evaluation. False when there is nothing to do.

    Progress is the length of `cases`, so a restarted worker simply goes on.
    shortcut: no row lock, so one worker only; claim rows like jobs before adding a second GPU worker.
    """
    with SessionLocal() as db:
        row = db.scalar(select(Evaluation).where(Evaluation.state.in_(("queued", "running")))
                        .order_by(Evaluation.state.desc(), Evaluation.created_at, Evaluation.model_name).limit(1))  # "running" > "queued"
        if row is None:
            return False
        row_id, done, set_name, model_name = row.id, len(row.cases), row.set_name, row.model_name
        if row.state == "queued":
            row.state, row.started_at = "running", datetime.now(timezone.utc)
            db.commit()

    result = error = None
    total = used = of = 0
    try:
        set_cfg, model_cfg = config.get("evaluation_sets", {}).get(set_name), config["models"].get(model_name)
        if not set_cfg or not model_cfg:
            raise ValueError("The model or the test set is no longer configured on the worker")
        fold = set_cfg.get("fold")
        if fold is not None and not model_cfg.get("train_cases_known", True):
            raise ValueError("It is not recorded which of these cases the model was trained on, so a score would not be valid")
        usable = unseen_checkpoints(model_cfg, fold)
        used, of = len(usable), len(checkpoint_paths(model_cfg))
        if not usable:
            raise ValueError("Every checkpoint of this model was trained on these cases")
        needs = required_inputs(model_cfg)
        cases = [c for c in list_cases(set_cfg["root"], fold) if all(c[m] for m in needs)]
        total = len(cases)
        if not total:
            raise ValueError("No case of this test set has the images the model needs")
    except Exception as e:
        error = f"{type(e).__name__}: {e}"
    else:
        if done < total:
            try:
                result = score_case(cases[done], {**model_cfg, "checkpoints": usable})
            except Exception as e:  # one bad case is counted, not fatal
                log.exception("evaluation %s case %s failed", row_id, cases[done]["case_id"])
                result = {"case_id": cases[done]["case_id"], "error": f"{type(e).__name__}: {e}"[:500]}

    with SessionLocal() as db:
        row = db.get(Evaluation, row_id)
        if row.state != "running":  # cancelled meanwhile
            return True
        row.total, row.checkpoints_used, row.checkpoints_total = total, used, of
        if result:
            row.cases = [*row.cases, result]
        if error:
            row.state, row.error = "failed", error[:1000]
        elif len(row.cases) >= total:
            row.summary = summarize(row.cases)
            row.state = "succeeded" if row.summary["n"] else "failed"
            row.error = None if row.summary["n"] else row.cases[0]["error"]
        if row.state != "running":
            row.finished_at = datetime.now(timezone.utc)
            log.info("evaluation %s %s %s", set_name, model_name, row.state)
        db.commit()
    return True
