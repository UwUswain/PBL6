# Kế hoạch 4 việc được giao

Cập nhật: 18/12/2026, sau khi bạn trả lời các câu hỏi lần 1. Không có hạn nộp; làm theo thứ tự ưu tiên.

## 0. Những điều đã chốt

- Vẫn làm cho **PBL6 của nhóm mình**. Repo hwolp (u não) chỉ để **tham khảo** nghiệp vụ, animation, kéo thả, nút bấm, cách tổ chức; **không bắt chước y hệt**, không chép code.
- **Không xóa** chức năng nào của nhóm mình chỉ vì hwolp không có (ví dụ vai trò bệnh nhân, atlas vùng não, chế độ bệnh nhân song ngữ).
- Mục tiêu: một **công cụ dùng được thực tế**, không phải demo.
- **Chức năng nhận diện nhồi máu do Long làm.** Model trên máy này chỉ dùng làm ví dụ để test. Các việc ở đây không sửa pipeline nhận diện, model hay viewer đọc ảnh của Long.
- **Chỉ làm web, không làm app.** Làm cho máy tính trước; điện thoại mặc định responsive và PWA, thử trên Android.
- Server chỉ để **demo**, khoảng **5–10 người dùng**, ưu tiên miễn phí hoặc dùng chính máy này.
- Model mẫu: **top 3 ISLES-2022**.
- **Mỗi việc một nhánh**, kiểm tra kỹ để không đưa file thư viện hay file rác lên (sự cố 4.800 file ngày 12/12).
- (18/12, lần 2) **Xây trên bản `main` trong máy này**, không đợi PR #7 của Long, vì các nhánh của Long chỉ làm phần nhận diện. Nhánh `feat/core-workflows` đã tạo từ `main` (`fcc798c`).
- (18/12, lần 2) Phần đụng worker hoặc nghiệp vụ nhận diện: chưa làm. Việc cơ bản nào có ảnh hưởng tới phần đó thì **ghi rõ ảnh hưởng trước khi làm** (xem [08_doi_chieu_nghiep_vu.md](08_doi_chieu_nghiep_vu.md), mục 4).
- (18/12, lần 2) Đọc code hwolp trước, đối chiếu từng nghiệp vụ giống nhau theo 7 tiêu chí (tài liệu 08, mục 1), rồi mới code.
- (18/12, lần 2) Hook kiểm tra trước commit **đã cài** ở `.git/hooks/pre-commit` (không lên GitHub) và đã thử: chặn `node_modules`, `dist`, `.env`, checkpoint, dataset, file trên 5 MB, commit trên 100 file.

## 0b. Tiến độ (cập nhật 19/12)

| Việc | Trạng thái | Ở đâu |
|---|---|---|
| 1. Nghiệp vụ cơ bản | **Xong 6/6 đợt**, test trên máy. Còn nhỏ: trạng thái trống có nút hướng dẫn (E3); bấm đúp tạo bệnh nhân báo trùng mã; thẻ đếm trang Ca chụp chưa tự cập nhật | Nhánh `feat/core-workflows` (`609fdd9`), chi tiết ở tài liệu 08 |
| 2. Trải nghiệm bệnh nhân | **Phần 1 xong, đã thử trên Android thật (19/12)**: menu đáy, nút ≥ 44 px, PWA (manifest, icon; không service worker), API `no-store`. Còn: quyết định thêm lát cắt 2D hay giữ 3D; cài toàn màn hình cần HTTPS (việc 3) | Nhánh `feat/patient-experience` (`81a82d5`), tách từ nhánh việc 1 trên máy |
| 3. Server demo | **Hoãn sau bảo vệ**, chuyển sang phần Long phụ trách (Long quyết 20/12) | |
| 4. Dataset ngoài, model top 3 | **Hoãn sau bảo vệ**, chuyển sang phần Long phụ trách (Long quyết 20/12) | |
| **Tiếp theo (bạn giao 19/12)** | Đọc lại toàn bộ web, hiểu từng nghiệp vụ, **viết ca kiểm thử theo từng giai đoạn**, rồi **kiểm thử lại theo các ca đó** | Chưa bắt đầu |

- Tất cả commit chỉ ở máy này, **chưa push**. Gộp thử với `web-workspace` của Long đã qua (ghi ở `03_web_decisions_log.md`, 19/12).
- Báo Long: viewer trên `web-workspace` báo lỗi `Cannot read properties of null (reading 'style')` khi mở ca (có cả khi chưa gộp).
- Môi trường thử trên máy chạy thẳng API, worker và Vite (SQLite, không Docker). Thử điện thoại: thêm `--host` cho Vite rồi mở bằng địa chỉ mạng LAN của máy.

## 1. Tổng quan

| # | Việc | Ưu tiên | Nhánh (đề xuất) | Tách từ | Đầu ra |
|---|---|---|---|---|---|
| 1 | Nâng cấp nghiệp vụ cơ bản (bệnh nhân, bác sĩ, admin), tham khảo hwolp | **1** | `feat/core-workflows` (đã tạo) | `main` trên máy này | Tài liệu đối chiếu nghiệp vụ, code và test |
| 2 | Trải nghiệm bệnh nhân: máy tính trước, rồi điện thoại (responsive, PWA) | **2**, sau việc 1 | `feat/patient-experience` | `web-demo` sau khi việc 1 đã gộp | Cổng bệnh nhân hoàn chỉnh, dùng tốt trên Android |
| 3 | Server demo | 3 | `chore/demo-server` | `web-demo` | Web mở được từ ngoài mạng cho 5–10 người |
| 4 | Dataset ngoài ISLES và model top 3 ISLES-2022 | 3 | `feat/external-eval` | `web-demo` | Bộ test ngoài và bảng điểm các model |

Việc 3 và 4: **Hoãn sau bảo vệ**, chuyển sang phần Long phụ trách (Long quyết 20/12). Mục 5 và 6 bên dưới là ghi chép cũ, giữ để tham khảo.

## 2. Hiểu nghiệp vụ hwolp: đọc code hay chạy thử?

**Cả hai, theo thứ tự: đọc code trước, chạy thử sau.**

| Cách | Cho biết được gì | Không cho biết được gì |
|---|---|---|
| **Đọc code** | Gần như toàn bộ **nghiệp vụ**: bảng dữ liệu và quan hệ, quy tắc ai được làm gì, các trạng thái và cách chuyển trạng thái (ca chụp, job, mask), kiểm tra dữ liệu đầu vào, thông báo lỗi, luồng màn hình. Đọc code còn **chính xác hơn** bấm thử, vì thấy cả những nhánh lỗi hiếm gặp | Cảm giác khi dùng: animation, kéo thả mượt hay không, bố cục trông thế nào, tốc độ |
| **Chạy thử** | Giao diện thật, animation, kéo thả, nút bấm, cách một thao tác "cảm thấy" chuyên nghiệp | Quy tắc bên trong mà giao diện không lộ ra |

Cách làm cụ thể:

1. Clone hwolp vào một thư mục **ngoài repo của mình**, nên không thể lỡ commit.
2. Đọc model dữ liệu, các router API, worker, các trang frontend; ghi nghiệp vụ thành bảng (mục 3.2).
3. Chạy stack của hwolp bằng Docker, **tên project và cổng riêng**, không đụng stack PBL6. Phần AI của họ có thể không chạy được nếu thiếu trọng số; nghiệp vụ và giao diện thì vẫn xem được.
4. Mình chụp màn hình bằng trình duyệt ẩn để đối chiếu; **bạn tự bấm thử** để đánh giá animation và kéo thả, vì mình chỉ thấy ảnh tĩnh.
5. **Viết lại theo cấu trúc của mình**: tên, câu chữ, bố cục và cách làm của riêng nhóm. Không sao chép file nào.

## 3. Việc 1: nâng cấp nghiệp vụ cơ bản

### 3.1 Bảo đảm không xung đột

Mỗi nghiệp vụ tham khảo được xếp vào một trong bốn loại trước khi code:

| Loại | Nghĩa | Xử lý |
|---|---|---|
| **Bổ sung** | Mình chưa có, không đụng gì sẵn có | Làm |
| **Nâng cấp** | Mình có rồi, họ làm kỹ hơn | Mở rộng cái của mình, **giữ nguyên hành vi cũ**; test cũ phải vẫn qua |
| **Xung đột** | Hai bên có quy tắc ngược nhau | **Dừng, hỏi bạn.** Không tự quyết |
| **Bỏ qua** | Không hợp với bài toán nhồi máu hoặc trái hướng nhóm đã chọn | Ghi lý do |

Hàng rào kỹ thuật:

- **Chụp lại hành vi hiện tại trước khi sửa**: chạy toàn bộ test hiện có; bổ sung test cho những quy tắc quan trọng chưa có test (phân quyền, admin không xem dữ liệu lâm sàng, bệnh nhân chỉ thấy kết quả đã duyệt).
- Mỗi thay đổi kèm test; **test cũ phải qua hết** mới commit.
- Migration DB chỉ **thêm** cột, bảng; không xóa, không đổi nghĩa cột cũ.
- Không sửa vùng của Long: pipeline nhận diện, worker suy luận, viewer đọc ảnh, model. Nếu một nghiệp vụ buộc phải chạm vào đó thì báo bạn và Long trước.
- Mọi quyết định ghi vào `03_web_decisions_log.md`.

### 3.2 Các bước

| Bước | Làm gì | Đầu ra |
|---|---|---|
| 1a | Đọc code hwolp và chạy thử (mục 2) | Ghi chú nghiệp vụ theo vai trò |
| 1b | Lập **bảng đối chiếu**: nghiệp vụ, hwolp làm thế nào, mình đang làm thế nào, xếp loại (mục 3.1), đề xuất | `08_doi_chieu_nghiep_vu.md` |
| 1c | **Bạn duyệt bảng đối chiếu**, nhất là các dòng "Xung đột" | Danh sách việc đã chốt |
| 1d | Code theo từng nhóm nhỏ, mỗi nhóm một hoặc vài commit, có test | Code + test |
| 1e | Thử toàn luồng trên trình duyệt cho cả 3 vai trò | Báo cáo kết quả |
| 1f | Mở PR vào `web-demo` | PR |

### 3.3 Hướng nâng cấp dự kiến

Đối chiếu sơ bộ ngày 18/12 qua danh sách API; bước 1b sẽ xác nhận lại.

| Nhóm | Nghiệp vụ (tham khảo hwolp) | Hiện trạng của mình | Loại dự kiến |
|---|---|---|---|
| Đăng nhập | Giới hạn sai theo cả tài khoản và IP, báo thời gian chờ | Chỉ theo IP | Nâng cấp |
| | Thu hồi mọi phiên khi đổi mật khẩu hoặc khóa tài khoản | Cần kiểm tra | Nâng cấp |
| | Hết phiên thì đăng nhập lại bằng hộp thoại, không mất trang đang làm | Cần kiểm tra | Bổ sung |
| Ca chụp | Trạng thái "đủ ảnh" hiện rõ | Chưa rõ | Bổ sung |
| | Chống tạo trùng ca khi bấm hai lần | Chưa có | Bổ sung |
| Job | Chạy lại job lỗi; tự thu hồi job bị treo | Có hủy; chạy lại và thu hồi cần kiểm tra | Nâng cấp. **Hỏi Long trước**, vì đụng worker |
| Mask | Xóa mềm phiên bản mask kèm nhật ký | Chưa có | Bổ sung |
| Admin | Trang tổng quan và thống kê | Chưa có | Bổ sung |
| | Cài đặt hệ thống | Chưa có | Bổ sung |
| Giao diện | Cảnh báo thay đổi chưa lưu, trạng thái lưu, animation chuyển trang, kéo thả | Có một phần | Tham khảo cách làm, tự thiết kế |
| Bệnh nhân | (hwolp không có) | Có cổng bệnh nhân | **Giữ, không đổi** |

Các nghiệp vụ trong scope v2 mà hwolp không có (lịch hẹn, nhắn tin, thông báo, thông tin lâm sàng của ca, dòng thời gian) vẫn giữ trong kế hoạch của nhóm; làm sau phần tham khảo, khi bạn chọn.

## 4. Việc 2: trải nghiệm bệnh nhân

Bắt đầu khi việc 1 đã gộp vào `web-demo`. Mục tiêu: bệnh nhân có trải nghiệm tốt nhất, **máy tính trước, điện thoại sau**.

| Bước | Làm gì |
|---|---|
| 2a | Rà lại toàn bộ luồng bệnh nhân trên máy tính: đăng nhập, đổi mật khẩu lần đầu, danh sách kết quả, chi tiết kết quả, hồ sơ của tôi. Sửa chỗ khó hiểu, thêm trạng thái trống và trạng thái lỗi thân thiện |
| 2b | Responsive cho màn 360–430 px: menu dưới đáy, chữ to, nút tối thiểu 44 px, tương phản WCAG AA |
| 2c | Xem kết quả trên điện thoại: một lát cắt chính có tô vùng tổn thương và hình não minh họa. Không đưa viewer của bác sĩ lên điện thoại |
| 2d | PWA: icon, cài lên màn hình chính, mở toàn màn hình. **Không lưu dữ liệu y tế vào bộ nhớ đệm offline** |
| 2e | Thử trên Android thật. Điện thoại phải vào được web: cùng Wi-Fi với máy này, hoặc qua server của việc 3 |
| 2f | Trang bác sĩ và admin trên điện thoại: chỉ cần không vỡ bố cục |

## 5. Việc 3: server demo

**Hoãn sau bảo vệ**, chuyển sang phần Long phụ trách (Long quyết 20/12).

**Đề xuất: dùng chính máy này làm server, mở ra Internet bằng Tailscale Funnel** (miễn phí, có HTTPS, cấu hình đã có trên nhánh `web-workspace` của Long).

**Máy này đủ sức cho 5–10 người:**

| Thành phần | Máy này | Nhu cầu ước tính cho 5–10 người |
|---|---|---|
| CPU | i7-14700 | API và DB gần như không tải |
| RAM | 64 GB | Stack hiện tại cỡ vài GB |
| GPU | RTX 5060 8 GB | Mỗi lần chỉ chạy một ca, khoảng 1–7 giây/ca với model hiện có. 10 người bấm cùng lúc thì xếp hàng, chờ lâu nhất khoảng một phút |
| Ổ | Xem mục 7 | Mỗi ca DWI + ADC + FLAIR khoảng 5–20 MB; 100 ca khoảng 1–2 GB |
| Mạng | Mạng nhà | Chiều tải lên của mạng nhà quyết định tốc độ mở ảnh; cần đo |

Hạn chế: máy tắt hoặc mất mạng là web tắt. Nếu cần chạy 24/7 thì xem phương án miễn phí trên mạng (bước 3b). Các gói miễn phí thường không có GPU.

| Bước | Làm gì |
|---|---|
| 3a | Đo trên máy này: thời gian mỗi ca, RAM, VRAM; giả lập 10 người dùng cùng lúc |
| 3b | So các phương án miễn phí (Tailscale Funnel, Cloudflare Tunnel, gói VPS miễn phí) theo: HTTPS, giới hạn băng thông, có cần thẻ ngân hàng không |
| 3c | Cấu hình: đổi **mọi** mật khẩu mặc định trước khi mở ra Internet, giới hạn tải lên, sao lưu DB |
| 3d | Tài liệu bật và tắt server, kiểm tra sau khi bật |

Phần này dùng cấu hình deploy của Long, nên cần thống nhất với Long.

## 6. Việc 4: dataset ngoài và model top 3 ISLES-2022

**Hoãn sau bảo vệ**, chuyển sang phần Long phụ trách (Long quyết 20/12).

- Top 3 ISLES-2022 được gộp sẵn trong **DeepISLES** (trọng số trên Zenodo). `.gitignore` đã chặn thư mục `external/` cho đúng việc này. Kế hoạch cũ ước tính khoảng 8,5 GB trọng số. Tên và thứ hạng 3 đội cần xác minh lại từ bài báo gốc trước khi ghi vào báo cáo.
- Các model này **đã train trên cả 250 ca ISLES-2022**, nên phải chấm trên dataset khác mới có ý nghĩa.

| Bước | Làm gì |
|---|---|
| 4a | Khảo sát dataset công khai có DWI và ADC, có nhãn nhồi máu cấp, giấy phép cho phép dùng. Cần kiểm tra: ISLES 2015 (SISS, SPES), SOOP (OpenNeuro), APIS, ISLES 2024. Chưa xác minh bộ nào đạt |
| 4b | Tải về, chuyển định dạng giống ISLES (NIfTI, cùng hướng ảnh) |
| 4c | Tải DeepISLES, chạy thử ngoài web trước để xem chạy được trên RTX 5060 không, tốn bao nhiêu VRAM |
| 4d | Đưa vào trang Đánh giá model, chấm tất cả model trên cùng bộ test |
| 4e | Bạn xem điểm, chọn ngưỡng Đạt |

Việc này chỉ thêm model vào khu đánh giá của admin, **không đổi model mặc định** mà Long chọn cho bác sĩ.

## 7. Ổ đĩa

**Hiện trạng ngày 18/12:**

| Ổ | Loại | Còn trống | Đang chứa |
|---|---|---|---|
| C | SSD NVMe | 53,5 GB | Windows. **Không thêm gì** |
| D | SSD NVMe | 86,3 GB | Docker (17,4 GB) |
| G | HDD | 83,5 GB | Repo PBL6 (ISLES-2022 1,6 GB, `experiments` 3,5 GB, `.venv` 0,6 GB) |
| F | HDD (cùng ổ vật lý với G) | 175,6 GB | Gần như trống |
| E, H, I, J | HDD | 4–41 GB | Không dùng |

**Ước tính dung lượng cần thêm:**

| Việc | Thứ cần thêm | Ước tính |
|---|---|---|
| 1 | Clone hwolp + image Docker để chạy thử | 3–6 GB (xóa được sau khi tham khảo xong) |
| 1, 2 | Thư viện và bản build khi đổi nhánh | Dưới 1 GB |
| 3 | DB và ảnh của người dùng demo; bản sao lưu | 2–5 GB |
| 4 | Trọng số DeepISLES | Khoảng 8,5 GB |
| 4 | Môi trường hoặc image Docker để chạy DeepISLES | 10–20 GB |
| 4 | Dataset ngoài | 5–30 GB, tùy bộ chọn; chỉ tải DWI, ADC và nhãn |
| | **Tổng** | **Khoảng 30–70 GB** |

**Đề xuất:**

- Tạo một thư mục **`pbl6-external/`** nằm **ngoài repo**, chia 3 thư mục con: `references` (hwolp), `datasets` (dataset ngoài), `weights` (DeepISLES). Ổ G còn 83,5 GB, đủ cho phần này. Để ngoài repo thì không thể lỡ commit.
- Image Docker vẫn để trên D (SSD, Docker đã đặt ở đây). Giữ D trống tối thiểu **30 GB**; dọn image cũ bằng `docker system prune` khi gần chạm mức này.
- Nếu G xuống dưới 30 GB thì chuyển `datasets` sang F (còn 175 GB). F và G nằm trên cùng ổ vật lý nên tốc độ như nhau.
- Không để gì mới trên C.
- Dọn khi xong: image Docker của hwolp sau khi tham khảo xong; các file nén sau khi đã giải nén dataset.

## 8. Nhánh và chống đưa file rác lên GitHub

**Cách làm nhánh:**

- Mỗi việc một nhánh, tách từ `web-demo` mới nhất. Gộp vào `web-demo` qua PR; khi nhóm thống nhất mới gộp `web-demo` vào `main`.
- Nhánh việc 2 tách sau khi nhánh việc 1 đã gộp (việc 2 dùng kết quả việc 1).
- Long đang có PR #7 (`web-workspace` → `web-demo`). ~~Đợi PR #7 gộp rồi mới tách nhánh việc 1.~~ Đã đổi (18/12): xây trên `main` trên máy này, không sửa `CasePage`/`Viewer` để tránh trùng với Long. Khi gộp sẽ xung đột nhỏ ở `AppShell.tsx`, `index.css`, `i18n.tsx`; migration của mình là 0006, 0007 (nhánh Long dừng ở 0005 theo lần fetch 15/12).

**Chống đưa file rác lên** (đề phòng lặp lại sự cố 4.800 file):

1. `.gitignore` đã chặn `node_modules/`, `dist/`, `build/`, `.env`, `*.pth`, `*.nii.gz`, `*.zip`, `external/`, `tmp/`… ở mọi thư mục. Sẽ thêm: `references/`, `*.db`, `*.sqlite`, `*.ckpt`, `*.safetensors`, `*.npy`, `*.npz`, `*.h5`.
2. **Hook kiểm tra trước commit** cài trên máy này (`.git/hooks/pre-commit`, không lên GitHub). Hook chặn commit khi:
   - có file trong `node_modules/`, `dist/`, `build/` hoặc file `.env`;
   - có file lớn hơn 5 MB, hoặc có đuôi checkpoint hay dataset;
   - một commit có hơn 100 file (phải xác nhận lại).
3. Trước mỗi commit, mình liệt kê số file và danh sách file sẽ lên để bạn xem. Mỗi PR ghi số file trước và sau.
4. Mỗi người mới clone về chạy `npm install` trên máy họ. Thư viện không bao giờ nằm trên GitHub.

Số file hiện tại để đối chiếu: `main` 247, `web-demo` 251, `web-workspace` 267.

## 9. Câu hỏi còn lại

Đã trả lời hết các câu hỏi lần 1 và lần 2 (xem mục 0). Câu hỏi mới nằm ở mục 3 của [08_doi_chieu_nghiep_vu.md](08_doi_chieu_nghiep_vu.md).
