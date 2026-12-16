# Bàn giao: chuyển dự án PBL6 từ laptop sang PC

> **Cập nhật 09/12: PC đã dựng xong.** Các điểm dưới đây khác với nội dung gốc:
> - **PC dùng RTX 5060 nên phải dùng torch 2.8 (CUDA ≥ 12.8)**, không dùng lệnh cài torch 2.5.1/cu121 ở mục 3.3. Image worker cũng đã đổi sang torch 2.8; không quay lại bản khóa 2.5.1 ở mục 3.4.
> - **Checkpoint có sẵn trên PC** (SegResNet, SwinUNETR, MedNeXt), không phải chép từ laptop. Riêng v4 vẫn thiếu. Web đã có 8 model.
> - **M3 chưa đủ** chức năng viewer. Việc tiếp theo xem [web/04_product_scope_v2.md](web/04_product_scope_v2.md), thay cho thứ tự ở mục 4.
>
> Viết ngày 07/12/2026. Mục đích: trên PC mới, đọc file này là dựng lại được môi trường và biết làm gì tiếp.
> Lịch: **nộp chính thức ~15/12/2026**, **vấn đáp 31/12/2026**. Nhật ký quyết định web: [web/03_web_decisions_log.md](web/03_web_decisions_log.md).

## 1. Tiến độ hiện tại (đánh giá ngày 07/12)

### 1.1 Mô hình (phần ML)

| Hạng mục | Trạng thái | Số liệu |
|---|---|---|
| SegResNet baseline 5-fold | Xong | Dice TB 0,5503 ([kết quả](../experiments/results/segresnet_5fold_summary.md)) |
| **DualEncoderSegResNet v4** 5-fold (model chính) | Xong | **Không dùng số này, xem [#34](https://github.com/UwUswain/PBL6/issues/34).** OOF 250 ca: **Dice 0,7477 ± 0,1734** (median 0,7974), HD95 16,0 mm, F1 ổ 0,649 ([kết quả](../experiments/results/dual_segresnet_v4_5fold_summary.md)) |
| Ensemble v4 trên 106 ca chưa thấy | Xong | Dice 0,7537 (median 0,8078) |
| Tái lập NVAUTO (paper 22) | Đang dở / để tham khảo | [paper22_reproduction.md](paper22_reproduction.md), script `kaggle/nvauto_repro/` |

**Lỗ hổng cần lưu ý:** web hiện đang dùng `segresnet_fold0` (model cũ, yếu hơn) làm mặc định vì trên laptop **chỉ có checkpoint này** (`experiments/runs/segresnet_fold0_20260929_003648`, 28 MB). Checkpoint của **v4 (5 fold)** không có trên laptop. Mục `web/config.yaml` cho v4 đã có sẵn nhưng đang bị comment.

### 1.2 Web (giai đoạn 1–7)

| Mốc | Trạng thái |
|---|---|
| Web cũ `web/` (FastAPI + HTML/NiiVue, cổng 8000): viewer 4 ô, sửa mask, vùng não theo atlas, chế độ bệnh nhân, PDF, so sánh model | Xong, vẫn chạy song song |
| M0: hạ tầng `webapp/` (FastAPI + Alembic, React 19 + Vite + TS, Postgres, nginx, worker GPU, docker compose) | Xong |
| M1: đăng nhập JWT RS256 + refresh xoay vòng, phân quyền, admin, nhật ký | Xong |
| M2: bệnh nhân, ca chụp, upload có kiểm tra, hàng đợi job + worker GPU, mask có phiên bản, duyệt | Xong (ca 0121: 4,664 mL, Dice 0,9005 trong Docker) |
| M3: viewer React, sửa mask (lưu phiên bản mới), cổng bệnh nhân bản 1 | Xong |
| **M4**: admin theo dõi job/benchmark, khu vực chờ bệnh nhân bản 2, model DeepISLES trong worker, CI, rà soát bảo mật, tập dượt | **Chưa làm** |

Kiểm tra ngày 07/12 trên laptop: `pytest tests/test_webapp_*.py tests/test_metrics.py` → **23 passed, 1 skipped**.

**Đánh giá chung:** so với kế hoạch (M0–M3 trước 15/12) thì **đúng tiến độ, còn dư ~8 ngày**. Rủi ro còn lại không nằm ở code mà ở: (1) web chưa chạy model tốt nhất (v4), (2) báo cáo/tài liệu nộp, (3) dựng lại môi trường trên máy mới (Docker + GPU) và chốt máy dùng khi bảo vệ.

## 2. Thứ có trên GitHub và thứ phải chép tay

Repo: `https://github.com/UwUswain/PBL6`, nhánh làm việc **`web-demo`** (chưa merge vào `main`).

Git **không** chứa các thứ sau (bị `.gitignore`), phải chép bằng ổ cứng/USB/Drive:

| Thứ cần chép | Đường dẫn trên laptop (trong repo) | Dung lượng | Bắt buộc? |
|---|---|---|---|
| Checkpoint model web | `experiments/runs/segresnet_fold0_20260929_003648/` | 28 MB | **Có** (web và worker cần) |
| Checkpoint v4 5 fold | không có trên laptop: lấy từ máy/Kaggle của người đã train | ~? | Rất nên (để web dùng model chính) |
| Dataset ISLES-2022 | `ISLES-2022/` (chép nguyên thư mục, giữ cấu trúc) | 26 GB | Có, nếu muốn train/eval hoặc có danh sách ca mẫu trên web |
| File bí mật web | `webapp/.env` | < 1 KB | Không: tạo lại từ `webapp/.env.example` |
| Trọng số DeepISLES (NVAUTO/SEALS/Factorizer) | `external/` (đang tải dở 5,0/8,5 GB) | 5,2 GB | Không: nên tải lại trực tiếp trên PC |
| Skill `taste-skill` cho Claude Code | `D:\PBL6-test_model\.claude\skills\` (ngoài repo) | nhỏ | Không |
| Tài liệu tham khảo | `10papers/` | 20 MB | Không |

Lưu ý: `external/env_nnunet` là một venv Python, **không chép được sang máy khác**, phải tạo lại.

## 3. Cài đặt trên PC

### 3.1 Phần mềm cần cài

- Git, Python **3.12**, Node.js **22** (chỉ cần nếu chạy frontend ở chế độ dev).
- Driver NVIDIA mới (nếu PC có GPU NVIDIA).
- **Docker Desktop** dùng nền WSL2. Có thể chuyển nơi lưu dữ liệu Docker sang ổ phụ: Settings → Resources → Advanced → Disk image location.

### 3.2 Lấy code

```powershell
git clone https://github.com/UwUswain/PBL6.git
cd PBL6
git checkout web-demo
```

Sau đó chép checkpoint và dataset (mục 2) vào đúng đường dẫn tương đối trong repo.

### 3.3 Môi trường Python (train, test, web cũ)

Laptop dùng: Python 3.12.0, **torch 2.5.1 + CUDA 12.1**, MONAI 1.6.x. Cài torch **trước** để pip không tự kéo bản torch khác:

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install torch==2.5.1 torchvision==0.20.1 --index-url https://download.pytorch.org/whl/cu121
pip install -r requirements.txt
python -c "import torch; print(torch.__version__, torch.cuda.is_available())"
```

Nếu PC có GPU đời mới (RTX 50xx) thì CUDA 12.1 không hỗ trợ: dùng bản torch có CUDA 12.8 trở lên và ghi lại quyết định vào nhật ký.

Kiểm tra:

```powershell
python -m pytest tests -q
python -m uvicorn web.app:app --port 8000   # web cũ: http://127.0.0.1:8000
```

Nếu web cũ báo "Không tải được thư viện hiển thị NiiVue": Git trên Windows (`core.autocrlf=true`) đã đổi xuống dòng của `web/static/vendor/niivue-0.69.0.umd.js` sang CRLF, nên mã băm `integrity` không khớp và trình duyệt chặn file. Từ commit có `.gitattributes`, Git giữ nguyên file này. Clone trước đó thì sửa bằng cách lấy lại file:

```powershell
git pull
del web\static\vendor\niivue-0.69.0.umd.js
git checkout -- web/static/vendor/niivue-0.69.0.umd.js
```

Rồi tải lại trang bằng Ctrl+F5.

### 3.4 Nền tảng web mới (Docker)

```powershell
cd webapp
copy .env.example .env      # rồi sửa POSTGRES_PASSWORD và BOOTSTRAP_ADMIN_PASSWORD
docker compose up -d --build
```

Mở http://localhost:8080, đăng nhập bằng tài khoản admin trong `.env` (lần đầu bắt đổi mật khẩu).

- Kiểm tra GPU trong worker: `docker compose exec worker python gpu_check.py`.
- Worker đọc checkpoint qua `../experiments/runs` (mount chỉ đọc), nên phải chép checkpoint trước khi chạy AI.
- Image worker ~10,5 GB; giữ khóa torch 2.5.1 trong `webapp/worker/constraints.txt` (lý do: sự cố 25/11 trong nhật ký).
- `mem_limit` trong `docker-compose.yml` được đặt nhỏ cho laptop 16 GB. Trên PC có thể nâng (worker 4g → 8g) nếu cần, nhưng **phải giữ nguyên trên máy dùng để bảo vệ** nếu máy đó vẫn là laptop.
- Frontend chế độ dev (tùy chọn): `cd webapp/frontend; npm ci; npm run dev`.

### 3.5 Claude Code trên PC

Bộ nhớ của Claude Code nằm trên laptop (`C:\Users\admin\.claude\projects\...`), không theo repo. Những điều cần nhắc lại cho Claude trên PC:

- Commit theo kiểu `type(scope): mô tả ngắn tiếng Anh`, thân là danh sách gạch đầu dòng chi tiết; **không** thêm dòng Co-Authored-By; làm trên nhánh riêng; chỉ commit/push khi được yêu cầu, và nhắc commit sau mỗi phần quan trọng.
- Mọi quyết định web ghi vào `docs/web/03_web_decisions_log.md` (để ôn vấn đáp).
- Không xóa gì ngoài dự án; muốn xóa trong dự án thì commit trước.
- `claude.md` ở gốc repo là skill "ponytail" (giải pháp tối giản), Claude Code tự đọc khi mở repo.

## 4. Việc tiếp theo (theo thứ tự ưu tiên)

### Trước 15/12 (nộp)

1. **Dựng môi trường PC** theo mục 3, chạy được `pytest` và `docker compose up`, chạy AI thành công 1 ca (đối chiếu ca 0121: 4,664 mL, Dice 0,9005 với model fold 0).
2. **Đưa model v4 vào web:** lấy checkpoint v4 (5 fold hoặc fold 0), bỏ comment mục v4 trong `web/config.yaml`, đặt `default_model`, chạy `python -m pytest tests/test_web.py`, kiểm tra trong Docker. Đây là cải thiện lớn nhất về chất lượng kết quả trên web.
3. **Chốt bản nộp:** quyết định merge `web-demo` → `main` (qua pull request) hay nộp từ nhánh; gắn tag (ví dụ `v1.0-submission`).
4. **Báo cáo & tài liệu nộp:** cập nhật README (phần `webapp/` chưa được mô tả trong README), số liệu v4, ảnh chụp màn hình web.
5. Quyết các việc còn treo trong nhật ký: lệnh khôi phục admin; có bỏ bắt buộc mật khẩu bootstrap trong `.env` không.

### 16–30/12 (M4 + chuẩn bị bảo vệ)

6. Trang admin theo dõi job/worker và bảng benchmark model.
7. Khu vực chờ của bệnh nhân bản 2 (nội dung cần bàn trước).
8. Tải lại trọng số DeepISLES trên PC, đưa NVAUTO/SEALS/Factorizer vào worker (ghi rõ chúng đã train trên cả 250 ca).
9. CI (GitHub Actions chạy `pytest`), rà soát bảo mật.
10. **Chốt máy bảo vệ** (laptop RTX 4060 như đã quyết, hay PC): tập dượt `docker compose up` từ đầu trên đúng máy đó ít nhất 2 lần.
11. Ôn vấn đáp theo mục 3 của [nhật ký quyết định](web/03_web_decisions_log.md).
