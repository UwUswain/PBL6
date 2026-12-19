# Nhật ký quyết định web và ghi chú vấn đáp

> Ghi lại **mọi quyết định đã bàn** về web demo, kèm lý do, để tra cứu và ôn vấn đáp (thi 31/12/2026).
> Cập nhật sau mỗi lần chốt việc mới. Chi tiết kỹ thuật các giai đoạn 1–6: [WEB_PLAN.md](../../WEB_PLAN.md).

## 1. Nhật ký

| Ngày | Quyết định | Lý do |
|---|---|---|
| trước 24/11 | Web chạy local: FastAPI và trang HTML/JS thuần dùng NiiVue; hai chế độ bác sĩ/bệnh nhân; tiếng Việt và tiếng Anh | Theo các file ý tưởng (big_Q, gehihi, gpt, zanti) |
| trước 24/11 | Đổi model qua `web/config.yaml`; FLAIR bật/tắt được; cọ sửa mask và diễn giải vùng não là bắt buộc | Yêu cầu của nhóm |
| trước 24/11 | Chế độ bệnh nhân **chỉ mở sau khi bác sĩ duyệt**; câu chữ chưa được người có chuyên môn y khoa duyệt | An toàn y khoa: web không phải công cụ chẩn đoán |
| 24/11 | Giai đoạn 6: vùng não theo **atlas thùy não** (FSL MNI + Harvard-Oxford), đăng ký affine mặt nạ não MNI vào mặt nạ não DWI bằng SimpleITK | Ảnh ISLES đã tách sọ, nên so mặt nạ với mặt nạ không phụ thuộc loại ảnh; mức thùy dễ hiểu với bệnh nhân. Không đo được độ chính xác (ISLES không có nhãn vùng não) |
| 24/11 | Quy tắc câu chức năng: nêu vùng chiếm ≥ 15% ổ; nêu chức năng nếu vùng đó ≥ 0,5 mL **và** ≥ 20% ổ; độ khớp atlas < 0,8 thì ẩn với bệnh nhân | Ổ rất nhỏ hoặc nằm rải rác thì chỉ nêu vị trí; tránh diễn giải sai |
| 25/11 | Viewer chia **4 ô riêng** (Coronal, Sagittal, Axial, 3D) bằng `setCustomLayout` của NiiVue | Dễ nhìn, trình bày gọn |
| 25/11 | Màu: bỏ hẳn xanh–trắng; theo **tông đen–đỏ** (tham khảo bảng màu rapidai.com: đỏ `#CE0E2D`, đen, xám than `#272D37`); đỏ chỉ dùng để nhấn; crosshair vàng hổ phách | Xanh–trắng bị lạm dụng, trông như template |
| 25/11 | Thêm model để so sánh: **NVAUTO, SEALS, Factorizer** lấy từ gói DeepISLES (Zenodo, 8,5 GB). **Bỏ PAT** (trọng số trên OneDrive, không tải tự động được). Repo NVAUTO gốc: Google Drive đã khóa | Có trọng số công khai; Factorizer repo gốc không kèm trọng số ISLES |
| 25/11 | NVAUTO chạy trong web (TorchScript). SEALS và Factorizer chạy trong **venv riêng** `external/env_nnunet` qua `web/runners/deepisles.py` | Chúng cần nnU-Net v1 / pytorch-lightning cũ; cài chung sẽ làm hỏng môi trường chính |
| 25/11 | Cảnh báo trên giao diện: cả 3 model ngoài đã train trên **toàn bộ 250 ca ISLES** | Dice của chúng trên ca mẫu sẽ cao hơn thực tế, không so công bằng với model nhóm |
| 25/11 | Bảng so sánh các lần chạy (ca, model, Dice, thể tích, thời gian); model thiếu trọng số hiện mờ | Phục vụ so sánh model |
| 25/11 | Git: nhánh **`web-demo`** (tách từ `long_exp`); commit `5a21547` (feat) và `65c5bef` (docs). Không dùng dòng Co-Authored-By. Mỗi phần quan trọng xong phải nhắc commit | Dễ merge về sau; không mất code |
| 25/11 | Tham khảo đồ án BraTS của nhóm bạn, chỉ đọc, lưu ngoài repo | Xem [02_reference_hwolp_brats_analysis.md](02_reference_hwolp_brats_analysis.md) |
| 25/11 | Giai đoạn 7 (tài khoản, quản lý, Docker): **phải làm mức sản phẩm, bắt buộc Docker khi bảo vệ**; chọn B hoặc C; đề xuất "C lõi" (≈ 16 ngày) | Xem [01_phase7_accounts_management_plan.md](01_phase7_accounts_management_plan.md) |
| 25/11 | **Chốt giai đoạn 7:** C đầy đủ (JWT RS256 xoay vòng, Postgres, hàng đợi job, worker GPU, admin đầy đủ); **viết lại giao diện bằng React + Vite + TypeScript**; bảo vệ trên **laptop RTX 4060**; được sửa tiếp sau khi nộp. Tổng ≈ 25 ngày, chia: M0–M3 trước 15/12, M4 trong 16–30/12 | Nhóm muốn mức sản phẩm, chuẩn ngành; quỹ thời gian đến 30/12 đủ. Giữ viewer cũ song song tới khi bản React làm được đủ chức năng |
| 25/11 | Ước lượng lại theo giờ làm việc cùng Claude Code: **≈ 24–39 giờ**, M0–M3 xong khoảng 2–4/12 nếu ngồi 4–6 giờ/ngày. Số 25 ngày trước đó là ngày công sinh viên tự code | Đơn vị cũ không đúng với cách làm thực tế |
| 25/11 | Quy tắc máy: mọi thứ tải về để ở ổ D; RAM/CPU dưới 90%; không xóa gì ngoài dự án; muốn xóa trong dự án thì commit trước. Dữ liệu Docker chuyển sang `D:\DockerData`; `.wslconfig` giới hạn WSL ở 6 GB RAM và 8 CPU, file swap đặt ở `D:\WSL` | Laptop 16 GB hay lag; ổ C gần đầy |
| 25/11 | **M0 xong:** `webapp/` gồm FastAPI + Alembic, React 19 + Vite 6 + TS 5.8, docker compose (postgres 16, api, nginx, worker); **worker trong Docker thấy RTX 4060** | Gỡ rủi ro lớn nhất (GPU trong Docker trên Windows) |
| 25/11 | **M1 backend xong:** Argon2id, JWT RS256 10 phút kèm kiểm tra phiên trong DB, refresh token xoay vòng có phát hiện dùng lại, khóa tạm khi đăng nhập sai, bắt đổi mật khẩu lần đầu, admin quản lý tài khoản, nhật ký; kiểm tra trên PostgreSQL qua nginx | Chi tiết trong commit `b3bb08d` |
| 25/11 | Cài skill **taste-skill** (`design-taste-frontend` 2.5.1, MIT) vào `D:\PBL6-test_model\.claude\skills` (ngoài repo). Chỉ dùng có chọn lọc: luật câu chữ, khả năng truy cập, hiệu năng, hover. Không áp luật kiểu trang quảng cáo (mỗi màn một section, ảnh stock, hiệu ứng shader) cho viewer và các trang nghiệp vụ | Skill viết cho website công ty/landing page; web của nhóm là ứng dụng y tế |
| 25/11 | **M1 frontend xong:** đăng nhập, bắt đổi mật khẩu, khung giao diện theo vai trò, admin quản lý tài khoản và nhật ký, Việt/Anh | Kiểm tra trên Chrome headless |
| 25/11 | **M2 xong:** bệnh nhân giả danh (mã, năm sinh, giới tính), ca chụp, tải ảnh có kiểm tra (chỉ đọc header, DWI/ADC cùng lưới, khóa ảnh sau khi AI chạy), hàng đợi job và worker GPU (`FOR UPDATE SKIP LOCKED`), mask có phiên bản, duyệt; trên Docker ca 0121 cho **4,664 mL, Dice 0,9005**, trùng hệt web cũ | Worker dùng lại nguyên `web/inference.py` và `web/regions.py` |
| 25/11 | Sự cố ổ D (còn 3 GB): pip tự nâng torch lên 2.15/cu132 khi cài MONAI 1.6 (metadata đòi torch ≥ 2.8), image worker phình 19,2 GB. Sửa: khóa torch 2.5.1 bằng constraints, cài MONAI `--no-deps`; image còn 10,5 GB; bộ nhớ đệm build đã dọn (được bạn đồng ý) | Giữ đúng môi trường đã train và kiểm chứng |
| 25/11 | Khác biệt chính: **vai trò bệnh nhân** (dễ hiểu, tôn trọng tâm lý, có khu vực chờ để bệnh nhân bấm, khám phá); họ tên thật: quyết sau *(đã quyết 08/12)* | Nhóm bạn không có vai trò này |
| 27/11 | RAM: "Docker" trên Task Manager là VM WSL; Linux giữ cache file (ảnh Docker, model) nên VM đứng ở mức trần (mặc định 50% = 8 GB). `.wslconfig`: `memory=5GB` + `autoMemoryReclaim=dropCache` để trả cache khi rảnh | Laptop 16 GB hay lag khi chạy song song IDE, trình duyệt |
| 27/11 | Đo lại RAM khi hệ thống chạy: VM WSL 4,9 GB = cache file 3,0 GB + 4 container 0,73 GB (worker 528 MB) + Docker engine ~0,3 GB + Ubuntu ~0,4 GB; ứng dụng Docker Desktop thêm ~0,9 GB trên Windows. Xả cache bằng tay: RAM máy 84% → 75%. `autoMemoryReclaim` (đã sửa đúng mục `[experimental]`) **không có tác dụng** với VM của Docker Desktop (rảnh 3 phút vẫn giữ 5 GB). Container `memtrim` (xả cache mỗi 5 phút, privileged) bị bộ kiểm tra an toàn chặn, nên không dùng; khi cần thì xả bằng tay | Đã tắt WSL integration của Docker với Ubuntu: Ubuntu không còn tự bật cùng Docker (~0,4 GB) |
| 27/11 | **M3 phần 1–2:** viewer React (4 ô, phóng to, nhảy lát có tổn thương, phím tắt) và sửa mask (cọ/tẩy/hoàn tác, lưu thành phiên bản mới, worker tính lại). Trong Docker: xóa 1 lát của ca 0121 → v2 = 4,088 mL, khớp tính tay | Test giao diện sửa mask bằng trình duyệt chưa chạy vì RAM máy 87–88% |
| 27/11 | **M3 xong (cổng bệnh nhân bản 1):** bác sĩ cấp tài khoản `bn-<mã>` (mật khẩu tạm, bắt đổi), bệnh nhân chỉ thấy ca **đã duyệt** của mình và đúng phiên bản đã duyệt; trang kết quả = não 3D trong suốt + giải thích (nội dung chuyển từ `web/static/patient_text.json`, giữ quy tắc an toàn 15% / 0,5 mL / 20% / atlas 0,8). Kiểm tra trong Docker và Chrome | Câu chữ vẫn là bản nháp, cần người có chuyên môn y khoa duyệt |
| 07/12 | Chuyển sang **PC (RTX 5060, i7-14700)**. Checkpoint đã train nằm sẵn trên PC. Môi trường local: `.venv` Python 3.11 + **torch 2.8.0/cu129** (torch 2.5.1/cu121 không hỗ trợ RTX 50xx, sm_120); bỏ pin `sympy==1.13.1` khi cài vì xung đột torch 2.8 | GPU đời mới bắt buộc CUDA ≥ 12.8 |
| 07/12 | Image worker đổi sang **`pytorch/pytorch:2.8.0-cuda12.8`**, constraints khóa `torch==2.8.0` | Chạy được trên cả RTX 4060 (laptop bảo vệ) lẫn RTX 5060; đúng yêu cầu torch ≥ 2.8 của MONAI 1.6. Cần build lại và kiểm tra ca 0121 trên laptop trước buổi bảo vệ |
| 07/12 | Thêm 7 model vào `web/config.yaml` từ checkpoint có sẵn: SegResNet 5 fold, SegResNet 2 kênh, SwinUNETR fold 0 / 5 fold / 2 kênh / eDWI, MedNeXt 5 fold; thêm `einops` (SwinUNETR cần). Mặc định vẫn `segresnet_fold0` | So sánh kiến trúc ngay trên web. Ca 0121 (fold 0 val): Dice 0,88–0,94 cho mọi model. Lưu ý: ensemble 5 fold đã thấy ca mẫu khi train (4/5 fold) nên Dice trên ca mẫu lạc quan |
| 07/12 | **GitHub chỉ chứa file nhẹ** (code, cấu hình, tài liệu). Checkpoint, dataset, file nén (`*.zip/*.rar/*.7z`), `10papers/` chỉ để trên máy. Bỏ theo dõi checkpoint `segresnet_fold0_20260929_003648` (file vẫn giữ trên máy); lịch sử git cũ vẫn còn bản 27 MB, không viết lại lịch sử | Repo nhẹ, clone nhanh; viết lại lịch sử phải force-push, dễ làm hỏng bản clone của cả nhóm |
| 07/12 | Docker trên PC: dữ liệu ở `D:\DockerData` (ổ C còn ít chỗ) | Image worker ~13,5 GB |
| 07/12 | M4: trang admin **Giám sát** (`/admin/monitor`, API `GET /api/v1/admin/monitor`): số job theo trạng thái, job chạy quá hạn, worker (lấy từ `worker_id` của job), bảng so sánh model (Dice kiểm định từ `config.yaml` + số lần chạy, lỗi, thời gian TB) và 50 job gần nhất | Không thêm bảng heartbeat hay migration: worker chỉ cập nhật job, đủ cho 1 GPU. Tổng hợp trong Python trên 2000 job gần nhất (chạy được cả SQLite và Postgres) |
| 07/12 | **Đổi mục tiêu:** từ bản demo thành web dùng được ngay (nghiệp vụ đầy đủ cho bác sĩ, admin, bệnh nhân). Danh sách tính năng đề xuất trong `docs/web/04_product_scope_v2.md` (nhóm tự sắp lịch), nhóm đang chốt | Tiến độ M0–M3 xong sớm, còn thời gian mở rộng trước khi bảo vệ |
| 08/12 | **Bỏ giả danh, lưu thông tin cơ bản của bệnh nhân:** họ tên, ngày sinh, giới tính, SĐT, email, địa chỉ, người liên hệ khẩn cấp (migration `0004`). CCCD, BHYT để sau | Nhóm chốt: web dùng được ngay cần biết bệnh nhân là ai. Thay cho quyết định giả danh ở `docs/web/01` mục 6 |
| 08/12 | Xóa bệnh nhân là **xóa mềm có lý do**, khôi phục được; các ca, mask và kết quả trên portal ẩn theo. Không xóa khi còn job đang chạy | Không mất dữ liệu y tế; nhầm thì khôi phục |
| 08/12 | Bệnh nhân tự sửa **chỉ thông tin liên lạc** (`PATCH /api/v1/me/profile`); họ tên, ngày sinh, giới tính do bác sĩ sửa | Tránh bệnh nhân đổi danh tính trong hồ sơ y tế |
| 08/12 | Nhật ký ghi **tên trường đã sửa, không ghi giá trị** | Nhật ký không thành nơi chứa thêm một bản dữ liệu cá nhân |
| 08/12 | Đánh giá model: bộ kiểm thử lấy từ **dataset gần giống ISLES-2022**; ngưỡng Đạt = **điểm của loại model đứng thứ 3** trong 3 loại cao nhất. Các tiêu chí cụ thể chốt sau | Nhóm chốt |
| 09/12 | Sửa lỗi **job kẹt ở "đang chạy"** (làm 07/12): worker dọn job quá hạn 30 phút cả lúc rảnh, không chỉ lúc khởi động | Worker chết rồi được Docker bật lại ngay thì hạn chưa hết, nên job bị bỏ qua mãi |
| 09/12 | Cài `design-taste-frontend` 2.5.1 trên PC (`~/.claude/skills`, ngoài repo). Vẫn theo quy tắc 25/11: không áp luật trang quảng cáo cho viewer và trang nghiệp vụ | Giống laptop |
| 09/12 | **Rà soát mâu thuẫn giữa các kế hoạch.** `04_product_scope_v2.md` là kế hoạch hiện hành; thứ tự ưu tiên ghi ở đầu file đó. **M3 chuyển về "chưa đủ"**: trang React thiếu bảng so sánh model, bảng vùng não đầy đủ, PDF, dòng cảnh báo AI. Admin không xem dữ liệu lâm sàng nên trưởng khoa gộp hồ sơ trùng. "Dùng ngay" là về phần mềm, không phải chẩn đoán thật | Nhiều tài liệu viết ở các thời điểm khác nhau, nói ngược nhau |
| 09/12 | **Ngưỡng Đạt chưa đặt sẵn:** giữ cả 8 model, đánh giá hết rồi nhóm xem điểm và tự chọn ngưỡng. Thay cho quy tắc "loại đứng thứ 3" ngày 08/12 | Trên máy chỉ có 3 loại model, loại thứ 3 cũng là loại yếu nhất |
| 09/12 | Thông tin cá nhân bệnh nhân là **dữ liệu giả**; ảnh MRI là **dữ liệu thật** từ dataset công khai gần giống ISLES-2022 (nhóm tự tìm). Máy bảo vệ: quyết sau | Không cần mã hóa dữ liệu cá nhân cho bản này; ảnh thật để kết quả AI có ý nghĩa |
| 09/12 | **M3 xong** trên trang React: cảnh báo AI, bảng vùng não đầy đủ, so sánh hai kết quả, xuất PDF. Hộp "Về mô hình" và ca mẫu có nhãn chuẩn chuyển sang phần đánh giá model | Hai mục đó cần chỉ số và nhãn chuẩn, cùng dữ liệu với màn hình đánh giá |
| 09/12 | PDF tạo bằng **hộp thoại in của trình duyệt**, không thêm thư viện. Bản chưa duyệt ghi rõ "BẢN NHÁP" | Tiếng Việt và ảnh hiện đúng sẵn; báo cáo có chữ ký làm sau |
| 09/12 | Sửa giờ lệch 7 tiếng khi chạy local: SQLite bỏ múi giờ, nay `UTCDateTime` gắn lại UTC. Postgres không bị | Docker và local phải hiện cùng một giờ |
| 10/12 | **Đánh giá model chạy trong worker, từng ca một**, chỉ khi không có ca của bác sĩ đang chờ. Tiến độ = số ca đã lưu | Chấm cả bộ mất hàng chục phút; bác sĩ không phải chờ, worker chết thì chạy tiếp |
| 10/12 | Chấm trên ISLES fold 0 và **bỏ các checkpoint đã train trên những ca đó**; bộ dữ liệu ngoài thì dùng đủ ensemble | Ensemble 5 fold đã thấy toàn bộ ISLES, chấm thẳng sẽ cao giả |
| 10/12 | **Làm lại giao diện**, giữ tông đen–đỏ: đỏ chỉ dùng cho nút chính và mục đang mở. Trang ca bệnh chia hai cột (ảnh đứng yên bên trái, các bước bên phải); trang bệnh nhân hai cột; đầu trang dính | Trước đây bác sĩ phải cuộn khỏi ảnh mới chạy AI hoặc xem kết quả |
| 10/12 | Trang đăng nhập có lát cắt MRI thật kéo được (ca ISLES 0039, nhãn chuyên gia, CC BY 4.0, 72 KB). Chọn ca ổ vừa, không chọn ca nặng | Cho thấy ngay sản phẩm làm gì; bệnh nhân cũng vào trang này |
| 10/12 | Bỏ font Poppins, dùng Segoe UI/hệ thống. Chuyển động ngắn (dưới 0,3 giây), tắt khi máy bật giảm chuyển động | Poppins không có đủ dấu tiếng Việt và chưa từng được tải kèm |
| 10/12 | **Bảng màu y tế làm mặc định**: xanh `#2563EB` cho nút và liên kết, teal `#0D9488` cho mục đang chọn, cyan `#38BDF8` cho tiến trình AI, nền `#F8FAFC`, chữ `#0F172A`; màu riêng cho thành công, cảnh báo, lỗi, thông tin. Nút "Màu sắc" vẫn cho đổi sang Ngọc, Đỏ, Xám than và nền Tự động, Sáng, Tối (lưu trên trình duyệt; trang ca chụp mặc định nền tối). Thay quy tắc đen–đỏ, không xanh–trắng ngày 25/11 | Gợi cảm giác tin cậy, sạch, quen với web y tế; mỗi người vẫn đổi được |
| 10/12 | Bố cục và chữ theo hướng IBM: font **IBM Plex Sans** (OFL 1.1, để sẵn trong `webapp/frontend/src/fonts`), menu bên trái, góc vuông; trang ca chụp 3 cột (ảnh và chạy AI, viewer, kết quả và duyệt) | Tham khảo `awesome-design-md`; font có đủ dấu tiếng Việt, không cần mạng |
| 10/12 | Tên trên giao diện: **"Stroke MRI"** ở cả hai ngôn ngữ (web mới và web cũ), bỏ "PBL6 …" | Ngắn, dễ nhớ |
| 18/12 | Nâng cấp nghiệp vụ cơ bản theo đối chiếu với đồ án hwolp ([08_doi_chieu_nghiep_vu.md](08_doi_chieu_nghiep_vu.md)); chấm từng nghiệp vụ theo 7 tiêu chí, hòa thì giữ của nhóm. Phần nhận diện nhồi máu do Long làm, không đụng | Tham khảo cái tốt hơn, không bỏ chức năng riêng của nhóm |
| 18/12 | **Giữ xóa mềm** bệnh nhân (hwolp xóa hẳn) và **mã bệnh nhân duy nhất toàn hệ thống** (hwolp chỉ duy nhất theo bác sĩ) | Không xóa cứng dữ liệu y tế; tài khoản bệnh nhân là `bn-<mã>` nên mã không được trùng |
| 18/12 | Admin **không tạo tài khoản bệnh nhân** và **không đổi vai trò** từ hoặc sang bệnh nhân; vẫn khóa/mở được | Bệnh nhân bị đổi thành bác sĩ sẽ xem được dữ liệu lâm sàng; tài khoản bệnh nhân phải gắn với hồ sơ do bác sĩ cấp |
| 18/12 | Mật khẩu mới tối thiểu **12 ký tự** (trước là 10). Mật khẩu cũ ngắn hơn vẫn đăng nhập được, chỉ áp khi đặt mật khẩu mới | Theo mức của đồ án tham khảo; không bắt mọi người đổi ngay |
| 18/12 | **Nền giao diện dùng chung** (`components/Feedback.tsx`): thông báo nhỏ sau mỗi thao tác; hộp xác nhận tự thiết kế thay `confirm()`/`prompt()` của trình duyệt (xóa hồ sơ bắt nhập lý do ≥ 3 ký tự, khóa tài khoản phải xác nhận); khung chờ thay chữ "Đang tải"; lỗi tải trang có nút Thử lại; một trang lỗi không làm trắng cả web. Lỗi từ API được dịch sang tiếng Việt (`lib/errors.ts`); test `test_webapp_messages.py` báo khi API có câu lỗi mới chưa dịch. Không sửa `CasePage` và `Viewer` (vùng của Long) | Tham khảo hwolp (tiêu chí trải nghiệm). Trước đây hai trang Chờ duyệt và Kết quả của tôi hiện "Đang tải" mãi khi mất mạng |
| 18/12 | **Danh sách (đợt 4):** phân trang 20 dòng cho hồ sơ bệnh nhân và trang mới **Ca chụp** (`/doctor/cases`); từ khóa, bộ lọc, số trang nằm trên địa chỉ trang (tải lại hay gửi link vẫn giữ; nút Back quay lại trang/bộ lọc trước); ô tìm đợi 300 ms sau khi ngừng gõ. Trang Ca chụp có thẻ đếm theo trạng thái (thiếu ảnh, sẵn sàng, đang xử lý, chờ duyệt, lỗi, đã duyệt), bấm thẻ để lọc. API: `limit`/`offset` tùy chọn, tổng số trong header `X-Total-Count`, `GET /cases/counts`, `/cases?q=` và `status=a,b` | Tham khảo hwolp (tiêu chí 5). Thân phản hồi vẫn là danh sách như cũ, không truyền `limit` thì nhận đủ, nên code đang gọi các API này (kể cả phần của Long) không phải sửa. Giữ trang chủ bác sĩ là Bệnh nhân và giữ trang Chờ duyệt |
| 18/12 | **Ca chụp (đợt 3):** tạo ca gửi kèm khóa `Idempotency-Key`, nên nhấn đúp hoặc gửi lại sau khi mất phản hồi vẫn chỉ ra một ca; sửa ngày chụp và ghi chú (kể cả sau duyệt, có nhật ký tên trường đã đổi); **xóa mềm** ca kèm lý do, khôi phục được; ca có lượt AI đang chờ/chạy hoặc đã duyệt thì không xóa được (phải thu hồi duyệt trước); danh sách ca báo trước lý do chưa chạy AI được (`run_blockers`, ví dụ "Cần tải: ADC"). Migration `0006_case_edit`. Giao diện đặt ở trang bệnh nhân, không sửa `CasePage` | Tham khảo hwolp (tiêu chí 3 và 5). Xóa mềm cho thống nhất với hồ sơ bệnh nhân (B2). Không cho xóa ca đã duyệt để bệnh nhân không mất kết quả mà bác sĩ không chủ ý thu hồi. Khóa sinh bằng `getRandomValues` vì `randomUUID` không có trên địa chỉ http mạng LAN (thử bằng điện thoại) |
| 18/12 | Sửa lỗi **hai tab cùng làm mới phiên thì bị đăng xuất**: khóa dùng chung giữa các tab (Web Locks) khi gọi `/auth/refresh`. Đã tái hiện bằng trình duyệt thật: không khóa thì mất phiên ở vòng đầu, có khóa thì vẫn đăng nhập sau 5 vòng | Refresh token xoay vòng: tab thứ hai gửi token đã dùng, server coi là bị đánh cắp và thu hồi cả phiên. Web Locks chỉ có trên HTTPS hoặc localhost |

## 2. Việc đang dở

- Tải gói trọng số DeepISLES (trên laptop): dừng ở 5,0/8,5 GB (tải tiếp được, có kiểm tra MD5), chưa giải nén. Sau đó thêm 3 mục vào `web/config.yaml` và chạy thử.
- Giai đoạn 7: M0–M2 xong; M3 còn thiếu một số chức năng viewer; M4 mới xong trang Giám sát. Danh sách đầy đủ: [04_product_scope_v2.md](04_product_scope_v2.md) mục 7.
- Chờ bạn quyết: lệnh khôi phục admin; bỏ bắt buộc dòng mật khẩu bootstrap trong `.env`; file tải dở 5 GB `external/stroke_ensemble_weights.7z.parts`.
- Khu vực chờ của bệnh nhân: chờ bàn nội dung.

## 3. Câu hỏi vấn đáp có thể gặp (phần web)

**Vì sao chế độ bệnh nhân chỉ mở sau khi bác sĩ duyệt?**
AI có thể sai, nhất là với ổ nhỏ: Dice nhóm < 5 mL thấp. Bệnh nhân không được thấy kết quả chưa qua bác sĩ. Web là công cụ hỗ trợ, không phải công cụ chẩn đoán; dòng cảnh báo này luôn hiện trên trang.

**Vùng não lấy từ đâu, chính xác tới đâu?**
Atlas FSL (MNI Structural, Harvard-Oxford) được đăng ký affine vào ảnh DWI. Độ khớp mặt nạ não 0,88–0,93 trên 7 ca mẫu, và đã kiểm tra bằng mắt. Chỉ đúng ở **mức thùy**. Không đo được độ chính xác vì ISLES không có nhãn vùng não. Giới hạn này được ghi trên giao diện và trong báo cáo.

**Vì sao đăng ký affine mà không phi tuyến?**
Affine đủ cho mức thùy, chạy dưới 1 giây và ổn định. Phi tuyến (như ANTs SyN) dễ bị ổ tổn thương lớn kéo lệch hình, và chậm hơn nhiều. Hướng cải tiến: thêm phi tuyến có che vùng tổn thương.

**Dice của NVAUTO, SEALS trên web cao hơn model nhóm, vậy model nhóm kém?**
Không so như vậy được: ba model đó đã train trên cả 250 ca ISLES, gồm cả ca mẫu. Muốn so công bằng phải dùng số kiểm định chéo trong bài báo: NVAUTO 0,8086, Factorizer khoảng 0,76; model nhóm tốt nhất (Dual-Encoder SegResNet v4) 0,7477. Web hiện chưa chạy v4 vì thiếu checkpoint. Phân tích nguyên nhân chênh lệch (viết khi nhóm ở v3, 0,7235): `docs/paper22_reproduction.md`.

**Đăng nhập hoạt động thế nào, sao không chỉ dùng JWT đơn giản?**
- Access token là JWT ký RS256, sống ngắn (vài phút), chỉ giữ trong bộ nhớ trình duyệt, không để trong localStorage (tránh bị đánh cắp qua XSS).
- Refresh token là chuỗi ngẫu nhiên trong cookie httpOnly, xoay vòng mỗi lần dùng. Nếu token cũ bị dùng lại (dấu hiệu bị đánh cắp), cả họ phiên bị thu hồi.
- JWT đơn thuần không thu hồi được trước khi hết hạn. Lớp refresh lưu trong DB bù đúng điểm yếu đó: đăng xuất, khóa tài khoản hay đổi mật khẩu đều có hiệu lực ngay.

**Dữ liệu bệnh nhân được bảo vệ thế nào?**
- Web cũ (`web/`): ảnh tải lên được xóa sau khi xử lý.
- Nền tảng mới (`webapp/`): ảnh được lưu lâu dài trong volume Docker; quyền theo vai trò; bác sĩ chỉ thấy bệnh nhân của mình; bệnh nhân chỉ thấy ca đã duyệt của chính mình; mọi hành động có nhật ký.
- Lưu họ tên, ngày sinh, SĐT, địa chỉ (từ 08/12). CCCD, BHYT chưa lưu. **Chưa mã hóa khi lưu**, nên hiện chỉ dùng dữ liệu giả.

**Có chép đồ án nhóm khác không?**
Không. Nhóm chỉ tham khảo ý tưởng nghiệp vụ và giao diện (nguồn ghi trong báo cáo). Nền tảng **giống nhau ở phần lớn** (FastAPI, PostgreSQL, React, JWT xoay vòng, hàng đợi job) vì đó là lựa chọn phổ biến; code tự viết. Nhóm mình có vai trò bệnh nhân, viewer 3D, vùng não theo atlas và so sánh nhiều model, những thứ nhóm kia không có.
