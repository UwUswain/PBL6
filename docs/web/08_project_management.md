# Quản lý công việc trên GitHub

Cập nhật: 16/12/2026. Viết cho nhóm và cho phiên làm việc sau. Mục 1–4 là quy trình; mục 5–6 là đề xuất chờ Long duyệt.

## 1. Một việc đi như thế nào

| Trạng thái | Nghĩa là | Ai chuyển |
|---|---|---|
| Backlog | Ý tưởng, chưa duyệt làm | – |
| Todo | Đã duyệt, có milestone và priority | Long |
| In Progress | Đang viết code hoặc chạy test tự động | Người làm |
| Review / QA | Test tự động đã PASS, PR sẵn sàng, **chờ Long thử tay** | Người làm |
| Done | Long báo PASS, PR đã merge, Issue đã đóng | Long, hoặc người được Long giao |

- Test tự động không có cột riêng: nó luôn chạy trước khi sang Review / QA.
- Issue chỉ đóng sau khi Long báo PASS. PR gộp vào `web-demo` không tự đóng Issue, vì GitHub chỉ làm vậy với nhánh mặc định `main`.
- Chỉ đưa Issue lên board. PR được nối với Issue nên không cần thẻ riêng.
- Dấu vết cần có trong mỗi Issue: link PR, merge commit, kết quả test, kết quả thử tay.

## 2. Milestones

| Milestone | Hạn | Xong khi | Issue |
|---|---|---|---|
| M1 - Workspace Completion | 17/12 | #12 được nghiệm thu, PR #24 đã merge | #12 |
| M2 - Product Stabilization | 23/12 | Test chạy được trên máy khác, có CI, chốt cách xử lý phiên đăng nhập, đã cài thử trên một máy khác, đã chọn và chuẩn bị nơi deploy. Sau đó là Feature Freeze: chỉ sửa lỗi | #14, #23, #25, #26, #27, #28, #30 |
| M3 - Release Candidate | 25/12 | Dữ liệu demo sạch, bản deploy đã được xác minh, kiểm tra đủ trên máy bảo vệ, tài liệu, kịch bản | #29, #31, #32 |

Deployment là yêu cầu của đồ án, không chỉ là cài trên máy bảo vệ. Hai việc có Issue riêng; bản trên máy bảo vệ còn là phương án dự phòng khi mất mạng. Có gộp `web-demo` vào `main` hay không là quyết định chưa chốt.

Từ 26 đến 31/12 là dự phòng và tập dượt, không xếp việc mới. Issue không có milestone là việc sau ngày bảo vệ.

GitHub Project chưa tạo: token trên máy không có quyền `project`.

## 3. Labels

**Priority là thứ tự làm, không phải độ nặng của lỗi.** Độ nặng ghi trong nội dung Issue. Một lỗi nặng nhưng rất hiếm vẫn có thể là P2.

| Label | Nghĩa |
|---|---|
| P0 | Làm ngay: mất dữ liệu, lỗ hổng bảo mật, app không dùng được |
| P1 | Phải xong trước ngày bảo vệ |
| P2 | Làm nếu còn thời gian trước Feature Freeze |
| P3 | Sau ngày bảo vệ |
| `deploy-blocker` | Phải đóng trước khi cho người ngoài truy cập; không chặn demo trên một máy |

- Loại: `bug`, `enhancement`, `documentation` (có sẵn), `testing`.
- Phần: `viewer`, `safety` (có sẵn), `security`, `data`, `deployment`.
- Không tạo `workspace`, `frontend`, `backend`, `ai`, `technical-debt`: với khoảng 15 Issue mở, chúng không giúp lọc thêm gì.

## 4. Đánh giá #14, #15, #23

| Issue | Còn rủi ro gì | Priority | Trước khi public |
|---|---|---|---|
| #14 | Lỗi mạng và lỗi máy chủ đã xử lý. Còn các trường hợp phiên kết thúc khi có nét chưa lưu | P1 | Phải xong phần phiên kết thúc ngoài ý muốn |
| #25 (con của #14) | Bác sĩ bị đăng xuất ngoài ý muốn | P1 | Phải xong |
| #15 | Mất nét chưa lưu khi phiên thật sự hết hạn | P2 | Nên có, không bắt buộc |
| #23 | Không ghi đè phiên bản nào, nhưng phiên bản sau có thể thiếu phần sửa trước đó mà bác sĩ không được báo, rồi bị duyệt nhầm | P2 | Phải đánh giá và quyết định |

Cách xử lý phiên đăng nhập chưa chốt. Chi tiết và các phương án nằm ở tài liệu nội bộ, không ghi ở đây vì repository là public.

## 5. Đề xuất CI (chưa triển khai)

Một file `.github/workflows/ci.yml`, hai job chạy song song, trên `ubuntu-latest`:

```yaml
name: CI
on:
  pull_request:
  push: { branches: [web-demo, main] }
permissions: { contents: read }
concurrency: { group: "ci-${{ github.ref }}", cancel-in-progress: true }
jobs:
  frontend:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    defaults: { run: { working-directory: webapp/frontend } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm, cache-dependency-path: webapp/frontend/package-lock.json }
      - run: npm ci
      - run: npm run lint
      - run: npm run build   # gồm tsc
      - run: for f in src/lib/*.check.ts; do node "$f" || exit 1; done
  backend:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: "3.12", cache: pip, cache-dependency-path: "webapp/*/requirements.txt" }
      - run: pip install torch==2.8.0 --index-url https://download.pytorch.org/whl/cpu
      - run: pip install -r webapp/backend/requirements.txt -r webapp/worker/requirements.txt httpx monai==1.6.0 connected-components-3d
      - run: python -m unittest tests.test_webapp_api tests.test_webapp_auth tests.test_webapp_clinical tests.test_webapp_portal tests.test_webapp_evaluation
      - run: python check_mask_download.py
        working-directory: webapp/backend
      - run: python webapp/worker/check_case_status.py
        env: { DATABASE_URL: "sqlite://", APP_ROOT: ".", PYTHONPATH: "webapp/backend:webapp/worker:." }
```

- **Chi phí:** 0 đồng với repository public và runner thường.
- **Bảo mật:** chỉ có quyền đọc, không dùng secret, không dùng `pull_request_target`. Không có ảnh MRI, weights hay backup.
- **Phải làm trước:** 9 test của bác sĩ và bệnh nhân đang **bị bỏ qua mà vẫn báo OK**, vì chúng tìm ảnh ở `ISLES-2022/` còn dữ liệu nằm ở `data/raw/ISLES-2022/`. Thay bằng ảnh giả tạo ngay trong test.
- **Chưa đưa vào:** test trình duyệt (cần cả hệ thống, model và tài khoản) và test huấn luyện trong `tests/` (cần bộ thư viện ML đầy đủ).
- **Chỉ bật required checks** sau khoảng 5 PR chạy ổn định.

**Đã thử phần backend trên bản checkout sạch, trong container Linux ở máy Long:** 20/20 test PASS, gồm 9 test trên khi thay ảnh ISLES bằng ảnh giả. Cài thư viện 229 giây, chạy test khoảng 1 phút. File workflow ở trên chưa chạy trên GitHub, nên thời gian thật ở đó chưa biết.

## 6. Dữ liệu: đề xuất, chưa chạy

**Hiện có trong DB phát triển** (đọc bằng transaction chỉ đọc, 16/12, 17 giờ): 243 bệnh nhân `ZZTEST`, 2 ca ISLES, không có ca demo.

**Tách TEST, RESEARCH, DEMO:** dùng mã bệnh nhân `ZZTEST-`, `ISLES`, `DEMO-`, và đặt dữ liệu demo ở **một bộ container riêng** (cách làm có sẵn trong `webapp/deploy/`). Không cần thêm cột và không cần dọn DB phát triển.

**Ca kẹt `running` sau #18:** còn 190 ca, **đều là ZZTEST**; ca ISLES0002 đã tự đúng lại. Đề nghị không sửa DB. Nếu vẫn muốn sửa:

1. Sao lưu, rồi kiểm tra file đọc được (chạy trong `webapp/`):
   ```bash
   docker compose exec -T db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > <thư mục backup>/truoc_sua_status.dump
   docker compose exec -T db pg_restore --list < <thư mục backup>/truoc_sua_status.dump
   ```
2. Dừng worker. Chạy câu lệnh trong Issue #18, kết thúc bằng `ROLLBACK`. Số dòng phải bằng số đếm được ngay trước đó.
3. Chạy lại, so số dòng, rồi `COMMIT`. Số dòng khác thì `ROLLBACK`.
4. Đếm lại: không còn ca `running` nào thiếu job; số mask, phê duyệt và ca đã duyệt không đổi. Bật lại worker.

**Các bản sửa thử trên ISLES0002** (v8–v11, ngày 16/12): không xóa. Ca demo nên tạo mới từ ảnh gốc ở bộ container riêng, nên lịch sử này không ảnh hưởng. Nếu cần ẩn, bảng `mask_versions` có cột `deleted_at` và API đã bỏ qua các dòng có giá trị này; đặt lại `NULL` là hiện lại. Cần sao lưu trước, và giao diện chưa có nút cho việc đó.
