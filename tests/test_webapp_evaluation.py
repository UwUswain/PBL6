"""Model evaluation: scoring, leak filter, per-case stepping in the worker, admin-only API."""

import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

import nibabel as nib
import numpy as np

from tests.webapp_env import ADMIN_PASS, ADMIN_USER

ROOT = Path(__file__).resolve().parent.parent


class EvaluationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ.setdefault("APP_ROOT", str(ROOT))
        for p in (ROOT, ROOT / "webapp" / "worker"):
            sys.path.insert(0, str(p))
        from fastapi.testclient import TestClient

        from app.main import app

        cls.ctx = TestClient(app)
        cls.c = cls.ctx.__enter__()
        login = lambda pw: cls.c.post("/api/v1/auth/login", json={"username": ADMIN_USER, "password": pw})
        r = login("Strong-New-Pass-42")
        if r.status_code != 200:  # this file may run first
            h = {"Authorization": f"Bearer {login(ADMIN_PASS).json()['access_token']}"}
            r = cls.c.post("/api/v1/auth/change-password", headers=h,
                           json={"current_password": ADMIN_PASS, "new_password": "Strong-New-Pass-42"})
        cls.admin = {"Authorization": f"Bearer {r.json()['access_token']}"}

    @classmethod
    def tearDownClass(cls):
        cls.ctx.__exit__(None, None, None)

    def test_leak_filter(self):
        import evaluate

        cfg = {"checkpoints": [f"experiments/runs/m_fold{k}_2026/best.pth" for k in range(5)]}
        self.assertEqual([Path(p).parent.name for p in evaluate.unseen_checkpoints(cfg, 0)], ["m_fold0_2026"])
        self.assertEqual(len(evaluate.unseen_checkpoints(cfg, None)), 5)  # external data: the whole ensemble

    def test_lesion_counts_per_case(self):
        import evaluate

        def mask(*blocks):
            a = np.zeros((8, 8, 8), np.uint8)
            for b in blocks:
                a[b] = 1
            return a

        A, B = np.s_[1:3, 1:3, 1], np.s_[6, 6, 6]  # two lesions 26-apart
        big, edge = np.s_[1:6, 1:6, 1:3], np.s_[5:7, 5:7, 2]  # touch at one voxel: IoU 1/53 < 0.2
        cases = {  # name: (gt, pred, (pred_lesions, gt_lesions, fp_lesions, lcd, precision, recall))
            "hit": (mask(A), mask(A), (1, 1, 0, 0, 1.0, 1.0)),
            "extra_fp": (mask(A), mask(A, B), (2, 1, 1, 1, 0.5, 1.0)),
            "missed_fn": (mask(A, B), mask(A), (1, 2, 0, 1, 1.0, 0.5)),
            "both_empty": (mask(), mask(), (0, 0, 0, 0, 1.0, 1.0)),
            "pred_empty": (mask(A), mask(), (0, 1, 0, 1, 0.0, 0.0)),
            "gt_empty": (mask(), mask(B), (1, 0, 1, 1, 0.0, 0.0)),
            "same_count_wrong_place": (mask(A), mask(B), (1, 1, 1, 0, 0.0, 0.0)),  # FP is not the count difference
            "touch_below_iou": (mask(big), mask(edge), (1, 1, 1, 0, 0.0, 0.0)),
        }
        root, affine = Path(tempfile.mkdtemp(prefix="pbl6_lesions_")), np.diag([10, 10, 10, 1.0])
        keys = ("pred_lesions", "gt_lesions", "fp_lesions", "lcd", "lesion_precision", "lesion_recall")
        for name, (gt, pred, want) in cases.items():
            path = root / f"{name}.nii.gz"
            nib.save(nib.Nifti1Image(gt, affine), str(path))
            with mock.patch.object(evaluate, "predict", lambda paths, cfg: (nib.Nifti1Image(pred, affine), {})):
                got = evaluate.score_case({"case_id": name, "dwi": str(path), "adc": str(path), "flair": None, "mask": str(path)}, {})
            self.assertEqual(tuple(got[k] for k in keys), want, name)

    def test_run_from_api_to_summary(self):
        import evaluate

        from app.db import SessionLocal
        from sqlalchemy import select

        from app.models import Evaluation, EvaluationSet, ModelEntry

        root = Path(tempfile.mkdtemp(prefix="pbl6_eval_"))
        affine = np.diag([10, 10, 10, 1.0])  # 1 voxel = 1 mL
        gt = np.zeros((8, 8, 8), np.uint8)
        gt[1:3, 1:3, 1] = 1  # 4 mL, found
        gt[6, 6, 6] = 1  # 1 mL, missed
        pred = np.zeros_like(gt)
        pred[1:3, 1:3, 1] = 1
        masks = {"a_hit": gt, "b_empty": np.zeros_like(gt), "c_bad_grid": gt[:-1]}
        for name, mask in masks.items():
            (root / name).mkdir()
            for k, data in (("dwi", gt), ("adc", gt), ("mask", mask)):
                nib.save(nib.Nifti1Image(data, affine), str(root / name / f"{k}.nii.gz"))
        (root / "d_no_mask").mkdir()
        config = {"evaluation_sets": {"ext": {"label": "Ext", "root": str(root)}},
                  "models": {"ev1": {"modalities": ["dwi", "adc"], "checkpoints": ["x_fold1_/b.pth"], "arch": "segresnet"},
                             "ev2": {"modalities": ["dwi", "flair"], "checkpoints": ["x_fold1_/b.pth"], "arch": "segresnet"},
                             "ev3": {"modalities": ["dwi"], "checkpoints": ["x_fold0_/b.pth"], "arch": "segresnet", "train_cases_known": False}}}
        config["evaluation_sets"]["isles"] = {"label": "ISLES", "root": str(root), "fold": 0}
        evaluate.register_sets(config)
        with SessionLocal() as db:
            for name in config["models"]:
                db.merge(ModelEntry(name=name, label=name, modalities=["dwi"], required=["dwi"], available=True, is_default=False))
            db.commit()

        url = "/api/v1/admin/evaluations"
        self.assertEqual(self.c.get(url).status_code, 401)
        body = {"set_name": "ext", "model_names": ["ev1", "ev2"]}
        self.assertEqual(self.c.post(url, headers=self.admin, json={**body, "set_name": "nope"}).status_code, 404)
        self.assertEqual(self.c.post(url, headers=self.admin, json={**body, "model_names": ["nope"]}).status_code, 400)
        self.assertEqual(self.c.post(url, headers=self.admin, json=body).status_code, 201)
        self.assertEqual(self.c.post(url, headers=self.admin, json=body).status_code, 409)  # already queued

        with mock.patch.object(evaluate, "predict", lambda paths, cfg: (nib.Nifti1Image(pred, affine), {})):
            self.assertTrue(evaluate.step(config))  # one case per step
            run = lambda m: next(r for r in self.c.get(url, headers=self.admin).json()["runs"] if r["model_name"] == m)
            self.assertEqual((run("ev1")["state"], run("ev1")["done"], run("ev1")["total"]), ("running", 1, 3))
            while evaluate.step(config):
                pass
        with SessionLocal() as db:  # per-case rows are what gets exported after a run; the API returns only the summary
            stored = db.scalar(select(Evaluation).where(Evaluation.model_name == "ev1")).cases
        self.assertEqual([c.get("fp_lesions") for c in stored], [0, 1, None])  # hit, false alarm on an empty label, bad grid
        s = run("ev1")["summary"]
        self.assertEqual((run("ev1")["state"], s["n"], s["failed"]), ("succeeded", 2, 1))  # the bad grid is counted
        self.assertAlmostEqual(s["dice_mean"], (8 / 9 + 0) / 2)
        self.assertAlmostEqual(s["avd_ml"], (1 + 4) / 2)
        self.assertEqual((s["no_lesion_cases"], s["no_lesion_false_alarms"]), (1, 1))
        self.assertEqual([(b["total"], b["missed"]) for b in s["missed"]], [(0, 0), (2, 1), (0, 0)])
        self.assertEqual(s["worst"][0]["case_id"], "b_empty")
        self.assertEqual(run("ev2")["state"], "failed")  # needs FLAIR, the set has none
        shown = {m["name"]: m["evaluation"] for m in self.c.get("/api/v1/admin/monitor", headers=self.admin).json()["models"]}
        self.assertEqual(shown["ev1"], {"set": "Ext", "n": 2, "dice_mean": s["dice_mean"]})
        self.assertIsNone(shown["ev2"])  # shown as "not evaluated"

        with SessionLocal() as db:
            db.get(EvaluationSet, "isles").case_count = 50
            db.commit()
        self.assertEqual(self.c.post(url, headers=self.admin, json={"set_name": "isles", "model_names": ["ev3"]}).status_code, 201)
        self.assertTrue(evaluate.step(config))
        self.assertEqual(run("ev3")["state"], "failed")  # its folder says fold 0, but nobody recorded its training cases
        self.assertIn("not recorded", run("ev3")["error"])
        self.assertEqual(self.c.post(url, headers=self.admin, json=body).status_code, 201)
        self.assertEqual(self.c.post(f"{url}/cancel", headers=self.admin).json(), {"cancelled": 2})
        self.assertFalse(evaluate.step(config))

    def test_small_lesion_filter_follows_the_config(self):
        from src.utils.postprocess import remove_small_lesion_islands
        from web.inference import load_config, min_lesion_voxels

        models = load_config()["models"]
        for name in ("dual_segresnet_v3_paired_f0", "dual_segresnet_v4fixed_paired_f0"):
            self.assertEqual(min_lesion_voxels(models[name], (2.0, 2.0, 2.0)), 0)  # nothing is removed, not even one voxel
        mask = np.zeros((30, 30, 30), np.uint8)
        for i, n in enumerate((1, 2, 3, 7, 8, 9)):
            mask[4 * i, 2, 1 : 1 + n] = 1
        for zooms in ((2.0, 2.0, 2.0), (1.8, 1.8, 4.8), (1.15, 1.15, 4.8), (1.0, 1.0, 1.0)):  # the old model keeps its rule
            kept = remove_small_lesion_islands(mask, min_size_voxels=min_lesion_voxels(models["dual_segresnet_v4"], zooms))
            np.testing.assert_array_equal(kept, remove_small_lesion_islands(mask, min_size_ml=0.008, voxel_spacing=zooms))

    def test_default_model_is_traceable(self):
        from web.inference import load_config

        config = load_config()
        default = config["models"][config["default_model"]]
        self.assertEqual(config["default_model"], "dual_segresnet_v3_paired_f0")
        self.assertRegex(default["sha256"], "^[0-9a-f]{64}$")  # weights checked before use (#36)
        self.assertNotEqual(default.get("train_cases_known"), False)
        for name in ("dual_segresnet_v4", "dual_segresnet_v4fixed_paired_f0"):  # still selectable
            self.assertIn(name, config["models"])

    def test_wrong_weights_are_refused(self):
        from web import inference

        path = Path(tempfile.mkdtemp(prefix="pbl6_weights_")) / "weights.pth"
        path.write_bytes(b"other weights")
        with mock.patch.dict(inference._MODEL_CACHE, clear=True), self.assertRaisesRegex(RuntimeError, "registered"):
            inference._load_models({"arch": "dual_segresnet", "modalities": ["dwi", "adc"], "checkpoints": [str(path)], "sha256": "0" * 64})

    def _tiny_weights(self):
        """A real, small dual_segresnet checkpoint and the config entry registered for it."""
        import hashlib

        import torch
        from src.models.builder import get_model

        kwargs = {"init_filters": 8, "fusion_mode": "bidirectional", "deep_supervision": True}
        path = Path(tempfile.mkdtemp(prefix="pbl6_weights_")) / "weights.pth"
        torch.save(get_model(model_name="dual_segresnet", in_channels=2, out_channels=1, **kwargs).state_dict(), path)
        cfg = {"arch": "dual_segresnet", "modalities": ["dwi", "adc"], "checkpoints": [str(path)], "kwargs": kwargs,
               "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
        return path, cfg

    def test_wrong_weights_are_refused_after_another_model_loaded_the_file(self):
        # Acceptance 2.6 (18/12): a second model ID on the same file got the first one's cached nets without a check.
        from web import inference

        _, right = self._tiny_weights()
        wrong = {**right, "sha256": "f" * 64}
        with mock.patch.dict(inference._MODEL_CACHE, clear=True):
            nets = inference._load_models(right)
            with self.assertRaisesRegex(RuntimeError, "registered"):
                inference._load_models(wrong)
            self.assertIs(inference._load_models(right), nets)  # the registered model still runs

    def test_weights_replaced_on_disk_after_loading(self):
        # What the check covers: the nets kept under an ID are the bytes that passed it. A file replaced later
        # is not read again until the worker restarts, and is refused then.
        from web import inference

        path, cfg = self._tiny_weights()
        with mock.patch.dict(inference._MODEL_CACHE, clear=True):
            nets = inference._load_models(cfg)
            path.write_bytes(b"other weights")
            self.assertIs(inference._load_models(cfg), nets)
            inference._MODEL_CACHE.clear()  # a worker restart
            with self.assertRaisesRegex(RuntimeError, "registered"):
                inference._load_models(cfg)

    def test_file_replaced_between_the_check_and_the_load(self):
        from web import inference

        path, cfg = self._tiny_weights()
        read = Path.read_bytes

        def read_then_replace(p):
            data = read(p)
            p.write_bytes(b"other weights")  # lands after the hash, before the load
            return data

        with mock.patch.dict(inference._MODEL_CACHE, clear=True), mock.patch.object(Path, "read_bytes", read_then_replace):
            self.assertEqual(len(inference._load_models(cfg)), 1)  # the checked bytes were loaded, not the new file


if __name__ == "__main__":
    unittest.main()
