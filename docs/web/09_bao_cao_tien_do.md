# Báo cáo tiến độ PBL6: nghiệp vụ cơ bản và web bệnh nhân

Cập nhật 19/12/2026. Bản trực tuyến (có bình luận): Claude Doc cùng tên.

## Tóm tắt

Việc 1 (nâng cấp nghiệp vụ cơ bản cho bác sĩ, admin và phần dùng chung) đã xong cả 6 đợt. Việc 2 (web bệnh nhân trên điện thoại) đã xong phần 1 và đã chạy trên một máy Android thật. Toàn bộ code mới chỉ commit trên máy, **chưa push lên GitHub của nhóm**.

| Việc | Trạng thái | Nhánh | Commit mới nhất |
| --- | --- | --- | --- |
| 1. Nghiệp vụ cơ bản | Xong 6/6 đợt | `feat/core-workflows` | `609fdd9` |
| 2. Trải nghiệm bệnh nhân | Xong phần 1 | `feat/patient-experience` | `3878fce` |
| 3. Server demo | Chưa làm | | |
| 4. Dataset ngoài và model top 3 ISLES-2022 | Chưa làm | | |

Không sửa phần nhận diện nhồi máu của Long: model, worker suy luận, `Viewer.tsx`, `CasePage.tsx`. Gộp thử với nhánh `web-workspace` của Long: có 2 xung đột chữ nhỏ, gỡ dễ, code sau khi gộp qua hết kiểm tra.

## Bối cảnh và nguyên tắc

Phần việc này lo các nghiệp vụ cơ bản của web (bệnh nhân, bác sĩ, admin), còn Long lo phần nhận diện nhồi máu. Thứ tự ưu tiên là việc 1 → việc 2, rồi tới việc 3 và 4.

- **Tham khảo, không sao chép:** đồ án [hwolp/Brain-Tumor-Segmentation](https://github.com/hwolp/Brain-Tumor-Segmentation) chỉ dùng để học ý tưởng nghiệp vụ và giao diện. Repo đó không có giấy phép nên không chép code hay câu chữ. Không bỏ chức năng nào của nhóm chỉ vì bên kia không có (cổng bệnh nhân, atlas vùng não, song ngữ).
- **Cách chọn khi hai bên làm cùng một nghiệp vụ:** chấm theo 7 tiêu chí xếp theo thứ tự: an toàn dữ liệu y tế, bảo mật, chịu được sự cố, truy vết, trải nghiệm, vận hành, chi phí. Bên nào hơn ở tiêu chí đứng trước thì thắng; hòa thì giữ của nhóm.
- **3 điểm hai bên làm ngược nhau, đã chốt giữ cách của nhóm:** mã bệnh nhân duy nhất toàn hệ thống (vì tài khoản bệnh nhân là `bn-<mã>`); xóa bệnh nhân là xóa mềm, có lý do, khôi phục được; admin không được đổi vai trò từ hoặc sang bệnh nhân.
- **Không đụng phần của Long.** Việc nào chạm tới phần đó thì ghi rõ ảnh hưởng trước khi làm (mục "Ảnh hưởng tới phần của Long").
- **Mỗi việc một nhánh,** và hook trước commit chặn `node_modules`, `dist`, `.env`, checkpoint, dataset, file trên 5 MB, để không lặp lại sự cố 4.800 file ngày 12/12.

Chi tiết đối chiếu từng nghiệp vụ nằm ở `docs/web/08_doi_chieu_nghiep_vu.md`, kế hoạch 4 việc ở `docs/web/07_ke_hoach_4_viec.md`, lý do từng quyết định ở `docs/web/03_web_decisions_log.md`.

## Việc 1: nâng cấp nghiệp vụ cơ bản (đã xong)

Sáu đợt đã làm và test trên máy, theo thứ tự lỗi thật và lỗ hổng quyền trước, giao diện chung sau, phần chạm vào màn hình của Long cuối cùng.

| Đợt | Nội dung | Người dùng thấy gì |
| --- | --- | --- |
| 1 | Sửa lỗi nhiều tab; chặn đổi vai trò bệnh nhân; mật khẩu tối thiểu 12 ký tự | Mở hai tab không còn bị đăng xuất bất ngờ. Admin không tạo hay đổi được tài khoản bệnh nhân |
| 2 | Nền giao diện dùng chung | Thông báo nhỏ sau mỗi thao tác, hộp xác nhận nói rõ hậu quả, khung chờ khi tải, nút Thử lại khi lỗi, một trang lỗi không làm trắng cả web. Lỗi từ máy chủ hiện bằng tiếng Việt |
| 3 | Ca chụp | Bấm Tạo ca hai lần chỉ ra một ca. Sửa ngày chụp và ghi chú. Xóa mềm có lý do và khôi phục. Hiện trước lý do chưa chạy AI được (thiếu ADC, AI tạm dừng, ca đã duyệt…). Migration `0006` |
| 4 | Danh sách | Phân trang 20 dòng, tìm kiếm và bộ lọc nằm trên địa chỉ trang (gửi link vẫn giữ). Trang mới **Ca chụp** cho bác sĩ, có thẻ đếm theo trạng thái |
| 5 | Admin | Trang **Tổng quan** (chỉ số đếm, không lộ tên bệnh nhân) là trang chủ admin. Trang **Cài đặt**: bật/tắt nhận lượt AI mới, giới hạn mỗi file, hạn mức dung lượng; hai admin cùng sửa thì người sau được báo. Nhật ký và tài khoản có lọc, phân trang. `/health/ready` nói rõ lý do chưa sẵn sàng. Migration `0007` |
| 6 | Đăng nhập lại giữa chừng; kéo thả tải ảnh | Hết phiên thì hiện hộp thoại nhập lại mật khẩu ngay trên trang, phần đang nhập không mất; các tab báo cho nhau. Ở trang bệnh nhân, kéo thả nhiều file DWI/ADC/FLAIR, thanh phần trăm từng file, file lỗi thì tải tiếp vào đúng ca vừa tạo |

API chỉ **thêm** trường và tham số, không đổi nghĩa cái cũ: danh sách vẫn trả về mảng như trước, tổng số nằm trong header `X-Total-Count`, không truyền `limit` thì nhận đủ. Code đang gọi các API này (kể cả của Long) không phải sửa.

## Việc 2: web bệnh nhân trên điện thoại (xong phần 1)

Bệnh nhân dùng được web trên điện thoại, và đã thử trên một máy Android thật qua Wi-Fi nhà ngày 19/12. Chỉ làm web, không làm app.

- **Không để lại ảnh MRI trên máy sau khi đăng xuất.** Trước đây API không cấm trình duyệt lưu đệm, nên file ảnh và kết quả có thể nằm lại trên điện thoại dùng chung hoặc bị mất. Giờ mọi phản hồi `/api/` có `Cache-Control: no-store`, kèm test.
- **Cài lên màn hình chính (PWA):** có manifest, icon 192/512 px và bản maskable cho Android. Chrome báo không có lỗi cài đặt. Cố ý **không** có service worker, nên không lưu gì để dùng khi mất mạng.
- **Giao diện điện thoại (≤ 760 px):** bệnh nhân có thanh menu ở đáy màn hình; bác sĩ và admin giữ thanh tab ở trên.
- **Màn hình cảm ứng:** mọi nút, ô nhập, ô chọn cao ít nhất 44 px.
- **Giờ duyệt** hiện cho bệnh nhân bỏ phần giây.
- Đã kiểm tra ở bề ngang 360 px: 4 trang bệnh nhân (kể cả đổi mật khẩu lần đầu), 3 trang bác sĩ, 4 trang admin, không trang nào cuộn ngang.

Cài thành ứng dụng mở toàn màn hình cần HTTPS. Qua địa chỉ `http` trong mạng LAN, Android chỉ tạo lối tắt mở bằng Chrome; HTTPS sẽ có khi có server demo (việc 3, hoãn sau bảo vệ).

## Ảnh hưởng tới phần của Long và kết quả gộp thử

Không file nào của Long bị sửa. Những chỗ chạm gián tiếp vào phần của Long:

| Thay đổi | Ảnh hưởng tới phần của Long |
| --- | --- |
| API ca chụp thêm `run_blockers`, `deleted_at`, `delete_reason` | Chỉ thêm trường, không đổi trường cũ |
| Admin tắt "nhận lượt AI mới" | Chỉ chặn *tạo* lượt mới. Worker, lượt đang chạy và lượt tính lại sau khi sửa mask không đổi |
| Đăng nhập lại giữa chừng | Viewer tải ảnh qua `fetchAuthed`, nên cũng được hỏi lại mật khẩu thay vì bị đẩy ra trang đăng nhập. Chưa thử khi đang vẽ mask |
| Kéo thả tải ảnh | Là component riêng `VolumeDrop`, đặt ở trang bệnh nhân. Ô tải ảnh trong `CasePage` giữ nguyên; Long muốn thì gắn component vào |
| API gửi `no-store` | Viewer giữ ảnh trong bộ nhớ nên không tải lại khi đổi lát cắt |
| Migration cơ sở dữ liệu | Thêm migration `0006`, `0007`. Nhánh của Long dừng ở `0005`; nếu Long cũng tạo `0006` thì một bên đổi số |

**Gộp thử với `origin/web-workspace`** (bản fetch ngày 15/12, gộp trong thư mục tạm rồi xóa):

- Xung đột chỉ ở `i18n.tsx` (hai bên cùng thêm chữ vào một chỗ, giữ cả hai) và `index.css` (Long bỏ 2 dòng `.run-row` đúng chỗ thêm CSS kéo thả, giữ CSS kéo thả, bỏ 2 dòng đó). `AppShell.tsx` tự gộp được.
- Sau khi gộp: tsc và eslint không lỗi, 3 bài tự kiểm tra của Long qua, 30/30 test backend qua.
- Màn hình ca chụp mới của Long không vỡ bố cục ở cỡ máy tính, máy tính bảng cảm ứng và điện thoại; ảnh chụp trước và sau khi gộp giống hệt nhau.
- `nginx.conf` mới của Long không đặt header bộ nhớ đệm, nên `no-store` của API tới được trình duyệt.
- Gộp với `web-demo` và `main`: không xung đột.

Nếu từ 15/12 Long đã đẩy thêm lên `web-workspace` thì cần gộp thử lại.

## Kiểm thử đã chạy

Mọi kiểm tra tự động đều qua ở commit mới nhất; kịch bản trên trình duyệt chạy bằng Chrome thật (không giao diện) với dữ liệu thử.

| Loại | Kết quả |
| --- | --- |
| Test backend `tests/test_webapp_*.py` | 30/30 qua (trước khi sửa: 20/20; thêm 10 test cho phần mới) |
| `tsc` và `eslint` frontend | Không lỗi |
| Kịch bản trình duyệt đợt 2–6 | 8, 8, 10, 10 và 23 kịch bản, đều qua (đợt 4 có 1 lần hỏng do lỗi của chính kịch bản, đã sửa) |
| Điện thoại cỡ 360 px, có giả lập cảm ứng | 11 trang không cuộn ngang, mọi nút ≥ 44 px, Chrome không báo lỗi cài PWA |
| Migration `0006`, `0007` | Nâng cấp → hạ cấp → nâng cấp trên bản sao DB, sao lưu trước khi áp vào DB thử |
| Android thật, cùng Wi-Fi | Đăng nhập, xem kết quả, xoay não 3D, sửa hồ sơ: chạy được (19/12) |

Một test bảo đảm mọi câu lỗi mới của API đều có bản dịch tiếng Việt: thêm câu lỗi mà quên dịch thì test báo.

## Hạn chế, rủi ro và việc còn mở

Không có hạn chế nào làm sai hay lộ dữ liệu; các điểm dưới đây là giới hạn đã biết và việc nhỏ chưa làm.

**Giới hạn đã biết**

- "Hoạt động gần nhất" của worker trên trang Tổng quan chỉ là dấu vết cuối; worker chưa gửi tín hiệu định kỳ nên khi rảnh, thời điểm này có thể cũ. Sửa được thì phải sửa worker (phần của Long).
- Hạn mức dung lượng kiểm tra trước khi tải, nên file cuối cùng có thể vượt hạn mức đúng bằng kích thước của nó; hạn mức chưa tính mask.
- Loại ảnh khi kéo thả chỉ đoán theo tên file; bác sĩ phải xác nhận, vì gán nhầm DWI với ADC là sai lâm sàng.
- Khóa chống chạy đua khi làm mới phiên chỉ có trên HTTPS hoặc `localhost`; qua `http` mạng LAN, mỗi tab tự làm mới riêng.
- Cài PWA toàn màn hình cần HTTPS (việc 3).

**Việc nhỏ chưa làm**

- [ ] Trạng thái trống có nút hướng dẫn (ví dụ "Chưa có bệnh nhân → Thêm bệnh nhân")
- [ ] Bấm đúp nút tạo bệnh nhân: lần thứ hai báo trùng mã (không tạo hồ sơ thứ hai)
- [ ] Thẻ đếm trên trang Ca chụp chưa tự cập nhật
- [ ] Bệnh nhân chưa có nút tự đổi mật khẩu sau lần đầu (trang đã có, thiếu đường dẫn)
- [ ] Quyết định thêm lát cắt 2D cho bệnh nhân trên điện thoại hay giữ mô hình 3D

**Lỗi thấy ở nhánh của Long:** viewer trên `web-workspace` báo `Cannot read properties of null (reading 'style')` khi mở ca, có cả khi chưa gộp gì. Ảnh vẫn hiện đủ.

## Kế hoạch tiếp theo

Việc kế tiếp là viết và chạy ca kiểm thử cho toàn bộ web, trước khi làm tiếp việc 2, 3 và 4. Không đặt mốc ngày.

1. **Ca kiểm thử theo nghiệp vụ.** Đọc lại toàn bộ web, liệt kê từng nghiệp vụ của bệnh nhân, bác sĩ và admin, rồi viết ca kiểm thử cho từng giai đoạn: đăng nhập và phiên, hồ sơ bệnh nhân, ca chụp và tải ảnh, chạy AI, duyệt kết quả, bệnh nhân xem kết quả, quản trị. Mỗi ca ghi điều kiện trước, các bước, kết quả mong đợi, kèm cả các trường hợp sai quyền, bấm hai lần, mất mạng, hai người sửa cùng lúc.
2. **Kiểm thử theo các ca đó** và báo kết quả từng ca (đạt, không đạt, lỗi tìm thấy). Lỗi nằm trong phần của Long thì ghi lại để Long xử lý.
3. **Việc 2, phần còn lại:** các việc nhỏ ở mục trên, và lát cắt 2D nếu nhóm chọn.
4. **Việc 3, server demo cho 5–10 người** (**Hoãn sau bảo vệ**, chuyển sang phần Long phụ trách (Long quyết 20/12)). Ghi chép cũ: dùng chính máy này (i7-14700, 64 GB RAM, RTX 5060 8 GB) và đường hầm miễn phí có HTTPS. Long đã có `deploy/` và `nginx.conf` trên `web-workspace`, nên dùng lại. Trước khi mở ra Internet phải đổi mọi mật khẩu mặc định.
5. **Việc 4, dataset ngoài và model top 3 ISLES-2022** (**Hoãn sau bảo vệ**, chuyển sang phần Long phụ trách (Long quyết 20/12)). Ghi chép cũ: tìm dataset có DWI, ADC và nhãn nhồi máu cấp (không phải ISLES-2022, vì các model này đã học trên đó), chạy thử DeepISLES, chấm chung trên trang Đánh giá model. Không đổi model mặc định mà Long chọn.

## Cần nhóm quyết hoặc phối hợp

| Việc | Ai | Ghi chú |
| --- | --- | --- |
| Chọn thời điểm push hai nhánh `feat/core-workflows` và `feat/patient-experience`, và gộp vào `web-demo` trước hay sau PR #7 của Long | Cả nhóm | Hai cách đều gộp được; xung đột chỉ ở `i18n.tsx` và `index.css` |
| Sửa lỗi `Cannot read properties of null (reading 'style')` của viewer | Long | Có trên `web-workspace` khi chưa gộp |
| Thử sửa mask khi phiên hết hạn, sau khi gộp | Long | Hộp thoại đăng nhập lại giữ nguyên trang, nên nét vẽ chưa lưu phải còn |
| Có gắn `VolumeDrop` (kéo thả nhiều file, thanh phần trăm) vào panel Dữ liệu của màn hình ca chụp không | Long | Component độc lập, không cần sửa nội bộ |
| Báo trước nếu tạo migration mới | Long | Tránh trùng số `0006`, `0007` |
| Dùng chung cấu hình `deploy/` cho server demo | Long và người làm việc 3 | Thống nhất trước khi mở web ra Internet |
