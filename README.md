# PBL6: Ischemic Stroke Lesion Segmentation (ISLES 2022)

Automated ischemic stroke lesion segmentation from multi-modal brain MRI scans (DWI, ADC, FLAIR) using deep learning.

## Repository Structure

```text
PBL6/
├── configs/             # Configuration files (YAML) for training and experiments
├── data/                # Dataset directory (Ignored by Git)
│   ├── raw/             # Raw BIDS-format ISLES-2022 dataset (immutable source)
│   ├── interim/         # Intermediate preprocessed data
│   └── processed/       # Resampled, normalized volumes ready for training
├── docs/                # Research papers, medical background notes, slicer scenes
├── experiments/         # Experiment logs, checkpoints, and tracking
├── notebooks/           # Jupyter notebooks for EDA and visualization
├── results/             # Evaluation metrics, predictions, reports
├── scripts/             # Entry point CLI scripts (inspect, preprocess, train, eval)
├── src/                 # Reusable source code modules
│   ├── dataset/         # PyTorch / MONAI dataset loaders & transforms
│   ├── models/          # Neural network architectures (UNet3D, Attention UNet, etc.)
│   ├── metrics/         # Medical segmentation metrics (Dice, HD95)
│   └── utils/           # Utilities (logger, path resolvers, seed)
├── requirements.txt     # Python dependencies
└── .gitignore           # Git ignore rules
```

## Quick Start

### 1. Environment Setup
Create and activate virtual environment:
```bash
python -m venv .venv
# Windows
.venv\Scripts\activate
# Linux/macOS
source .venv/bin/activate

pip install -r requirements.txt
```

### 2. Dataset Setup
Download the ISLES-2022 dataset and place it under `data/raw/`:
```text
data/raw/ISLES-2022/
├── dataset_description.json
├── participants.tsv
├── sub-strokecase0001/
└── ...
```

### 3. Inspect Dataset
Scan the dataset and generate shape & spacing statistics:
```bash
python scripts/inspect_dataset.py
```

## Web Demo

A local web app for viewing segmentation results: a clinician workspace (3 planes + 3D, lesion volume, comparison with the expert label) and a patient explanation mode that unlocks only after the clinician approves. Vietnamese and English UI. Runs fully offline.

### Run

From the repository root, with the environment above installed:

```bash
python -m uvicorn web.app:app --port 8000
```

Open http://127.0.0.1:8000. A CUDA GPU is used when available (about 2–3 s per case on an RTX 4060); CPU works but is slower.

Requirements:
- A checkpoint at the path listed in `web/config.yaml` (default model `dual_segresnet_v3_paired_f0`: `experiments/runs/dual_segresnet_fold0_20261111_132801/weights.pth`, checked against its SHA-256).
- For the sample-case list: the ISLES-2022 dataset under `ISLES-2022/` (path set by `data_dir` in `web/config.yaml`). Without it, use the "Upload files" tab.

### Demo walkthrough

1. Pick a case from **Featured cases** (all from the fold-0 validation set, so the default model never trained on them), then **Run segmentation**.
2. Tick **Compare with expert label**: red = AI only, green = expert only (missed by AI), orange = both.
3. Write an optional note for the patient and click **Approve**: the view switches to the see-through 3D brain with a plain-language explanation.
4. **Export PDF report** opens the browser print dialog; choose "Save as PDF".
5. **About the model** shows the architecture and evaluation metrics.

### Swapping in a new model

Add an entry under `models` in `web/config.yaml` (architecture, input channels in training order, checkpoint paths — several paths make an averaged ensemble — patch size, threshold, metrics) and set `default_model`. Restart the server, then run `python -m pytest tests/test_web.py`. No code change is needed as long as the model uses the same preprocessing as `get_val_transforms` (1 mm spacing, foreground crop, per-channel z-score).

### Editing patient-facing text

All patient explanation text (Vietnamese and English) lives in `web/static/patient_text.json`. It is a draft and has not been reviewed by a medical professional.

### Brain regions

`web/regions.py` registers the MNI152 brain mask to the DWI brain mask (affine, SimpleITK) and reports lesion volume per lobe-level region, shown in the clinician panel and in patient mode. Atlases in `web/atlas/` are from FSL (MNI Structural Atlas, Harvard-Oxford subcortical) and are licensed for non-commercial use only. Accuracy is lobe level and has not been measured: ISLES has no region labels.

### Data and image credits
ISLES-2022 training data: Hernandez Petzsche, M. R. et al. *ISLES 2022: A multi-center magnetic resonance imaging stroke lesion segmentation dataset.* Scientific Data 9, 762 (2022), https://doi.org/10.1038/s41597-022-01875-5. Released on Zenodo (https://doi.org/10.5281/zenodo.7153326) under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). No MRI volumes are stored in this repository. These pictures are derived from it; the changes are listed. Their source files (cases 0001, 0039, 0144, 0201) have the same size and CRC32 checksum as the files listed in the open v2.3 archive (checked against the archive's file index, not byte by byte). The Zenodo record gives CC BY 4.0, but the dataset's own `LICENSE` file, which ships inside that same archive, still says not to redistribute the data without the ISLES'22 team's written agreement, so the MRI files themselves are not shared here:

| File | Case | Changes |
|---|---|---|
| `webapp/frontend/public/brain-slices.webp` (login page) | 0039, DWI + expert label | 24 axial slices on one sheet, label in red |
| `experiments/results/edwi_comparison_demo.png` | 0001, DWI, ADC + expert label | one slice, contrast enhanced (CLAHE), label in red |
| `docs/slicer_scenes/2026-09-09-Scene.png` | 0144, FLAIR | 3D Slicer screenshot with a surface rendering |
| `webapp/frontend/public/landing/{workspace,result,brain3d}-{vi,en}.webp`, `step-ai-{off,on}.webp` (landing page) | 0201, DWI + ADC | screenshots of the app (anonymised patient MRI) showing the saved result of the default V3 model (made 16/12/2026 by `web.inference.predict`, loaded again for the screenshots, not re-run); `step-ai-*` is one DWI slice without and with that mask; the doctor and patient accounts and the approval are for illustration only |

## Clinical Platform (`webapp/`)

The multi-user version of the web demo: accounts and roles, patient records, a GPU job queue and approved results for patients. It reuses `web/inference.py`, `web/regions.py` and `web/config.yaml`, so both apps run the same models.

| Part | Stack |
|---|---|
| API | FastAPI + SQLAlchemy + Alembic, PostgreSQL 16 |
| Frontend | React 19 + Vite + TypeScript, NiiVue viewer |
| Worker | Python on the GPU, polls the job queue (`FOR UPDATE SKIP LOCKED`) |
| Proxy | nginx, the only exposed port (8080) |

Roles:
- **Admin:** create, lock and reset accounts; audit log; job and worker monitoring; model evaluation on labelled test sets (`evaluation_sets` in `web/config.yaml`). No access to clinical data.
- **Doctor:** patient records (name, birth date, sex, contact details; soft delete and restore), studies, validated DWI/ADC/FLAIR uploads, run a model, 4-panel viewer, mask editing saved as new versions, approve or withdraw a result.
- **Patient** (`bn-<code>`, issued by the doctor): sees only approved results, as a see-through 3D brain with a plain-language explanation; can edit their own contact details.

Personal data is not encrypted at rest yet: use made-up patients only. This is a decision-support prototype, not a diagnostic device.

Security: Argon2id passwords, JWT RS256 access tokens (10 min) checked against a server-side session, rotating refresh tokens with reuse detection, login lockout, forced password change at first login.

### Run (Docker)

Needs Docker Desktop with WSL2 and an NVIDIA driver. The checkpoints listed in `web/config.yaml` must be present under `experiments/runs/` (mounted read-only into the worker).

```powershell
cd webapp
copy .env.example .env   # set POSTGRES_PASSWORD and BOOTSTRAP_ADMIN_PASSWORD
docker compose up -d --build
docker compose exec worker python gpu_check.py
```

Open http://localhost:8080 and sign in as the bootstrap admin (the password must be changed at first login). The worker image uses PyTorch 2.8 + CUDA 12.8, which supports RTX 40xx and 50xx GPUs.

Current plan: [docs/web/04_product_scope_v2.md](docs/web/04_product_scope_v2.md). Design decisions and their reasons: [docs/web/03_web_decisions_log.md](docs/web/03_web_decisions_log.md).

## Documentation & Decisions

- **[ISLES-2022 Knowledge Vault](notes/00_ISLES2022_Knowledge_Vault.md):** Medical domain context, ischemic cascade, multi-modal MRI signals, and challenge guidelines.
- **[Model Benchmark Report](docs/Benchmark.md):** Early literature benchmark, which picked MedNeXt. MedNeXt reached 0.512. The web app's default model is now **Dual-Encoder SegResNet V3 Pos/Neg, fold 0**; **V4 (historical)** stays deployed for comparison. V3 was chosen from the paired fold-0 comparison with V4-Fixed ([report](experiments/results/paired_fold0_comparison_report.md), 50 validation cases); it is not claimed to be the best model overall. The old v4 5-fold Dice of 0.7477 is not valid ([history](experiments/results/dual_segresnet_v4_5fold_summary.md), see [#34](https://github.com/UwUswain/PBL6/issues/34)).
- **[Cloud GPU Pricing & Training Guide](docs/infra_budget.md):** GPU server rental analysis (RunPod / Vast.ai), budget estimation (~$10 USD), and remote training workflow.

