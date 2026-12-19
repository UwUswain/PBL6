# Đối chiếu nghiệp vụ cơ bản: PBL6 và nhóm tham khảo (hwolp)

Ngày 18/12/2026. Bước 1b của [kế hoạch 4 việc](07_ke_hoach_4_viec.md).

**Trạng thái (19/12):** 3 xung đột ở mục 3 đã chốt theo đề xuất. **Cả 6 đợt (mục 5) đã làm và test trên máy**: 30/30 test backend, kiểm tra bằng trình duyệt thật (lỗi hai tab, 8 kịch bản đợt 2, 8 đợt 3, 10 đợt 4, 10 đợt 5, 23 đợt 6). Đợt 1–5 đã commit trên máy (chưa push), đợt 6 chưa commit. E4 đặt ở trang bệnh nhân, không sửa `CasePage`. Ảnh hưởng tới phần của Long (mục 4): API ca chụp có thêm trường `run_blockers`, `deleted_at`, `delete_reason`, chỉ thêm, không đổi trường cũ; `CasePage` chưa dùng tới. Chưa commit, chưa đưa lên GitHub. Riêng E3 mới làm khung chờ và trạng thái lỗi; trạng thái trống có nút hướng dẫn chưa làm.

- Bản tham khảo: https://github.com/hwolp/Brain-Tumor-Segmentation, commit `1389847`, clone tại `G:\PROJECT\pbl6-external\references\hwolp` (ngoài repo). Repo không có LICENSE: chỉ học ý tưởng, không chép code hay câu chữ.
- Bản của mình: nhánh `feat/core-workflows`, tách từ `main` trên máy này (`fcc798c`).
- Mốc trước khi sửa: **20/20 test webapp qua** (`tests/test_webapp_*.py`).
- Cách đọc: toàn bộ model dữ liệu, các service bệnh nhân, ca chụp, người dùng, cài đặt và giám sát, các trang frontend chính của hwolp; toàn bộ backend và các trang frontend của mình. **Chưa chạy thử** giao diện hwolp, nên chưa đánh giá được animation.

## 1. Cách đánh giá "cái nào tốt hơn"

### 1.1 Bảy tiêu chí, xếp theo thứ tự ưu tiên

| # | Tiêu chí | Câu hỏi kiểm tra |
|---|---|---|
| 1 | **An toàn dữ liệu y tế** | Có làm mất, sai hoặc lộ kết quả cho người không được xem? AI có tới tay bệnh nhân khi bác sĩ chưa duyệt không? |
| 2 | **Bảo mật và quyền riêng tư** | Người không có quyền có làm được thao tác này không? Có lộ thông tin nào qua thông báo lỗi không? |
| 3 | **Chịu được sự cố** | Bấm hai lần, mở hai tab, mất mạng giữa chừng, hai người sửa cùng lúc: kết quả có còn đúng không? |
| 4 | **Truy vết** | Sau sự cố, có biết ai làm gì, lúc nào, từ đâu không? |
| 5 | **Trải nghiệm** | Mấy bước để xong việc? Có biết hệ thống đang làm gì không? Lỗi có nói rõ phải làm gì tiếp không? Có xác nhận trước thao tác khó hoàn tác không? Dùng được bằng bàn phím, đủ tương phản không? |
| 6 | **Vận hành** | Admin có tự xử lý được mà không cần sửa code hay vào máy chủ không? |
| 7 | **Chi phí** | Phải viết thêm bao nhiêu code? Có giải thích được khi vấn đáp không? Có test được không? |

### 1.2 Cách chấm một cặp nghiệp vụ giống nhau

1. **Viết kịch bản cụ thể** cho nghiệp vụ đó, ví dụ: "bác sĩ bấm Tạo ca hai lần liên tiếp", "mở web ở hai tab rồi để hết hạn phiên".
2. **Chạy kịch bản trên cả hai bản**: đọc code để biết mỗi bên xử lý thế nào; bên mình thì chạy thử thật hoặc viết test.
3. **So theo thứ tự tiêu chí**: bên nào hơn ở tiêu chí đứng trước thì thắng, dù thua ở tiêu chí sau. Ví dụ: một cách làm đẹp hơn (tiêu chí 5) nhưng làm mất dữ liệu (tiêu chí 1) thì thua.
4. **Hòa thì giữ của mình**, vì không đổi là rẻ nhất (tiêu chí 7).
5. **Ghi bằng chứng**: tên file của cả hai bên, để kiểm tra lại được.

## 2. Bảng đối chiếu

Loại: **Giữ** (mình bằng hoặc hơn) · **Nâng cấp** (mình có, họ làm kỹ hơn) · **Bổ sung** (mình chưa có) · **Xung đột** (quy tắc ngược nhau, bạn quyết) · **Của Long** (thuộc nghiệp vụ nhận diện, chỉ ghi ảnh hưởng).

### 2.1 Đăng nhập và phiên

| # | Nghiệp vụ | hwolp | PBL6 | Loại | Lý do (tiêu chí) |
|---|---|---|---|---|---|
| A1 | Argon2id, JWT RS256, refresh token xoay vòng, phát hiện token bị dùng lại | Có | Có | Giữ | Tương đương |
| A2 | Giới hạn đăng nhập sai theo (tài khoản, IP) và theo IP, báo thời gian chờ | Có | Có | Giữ | Tương đương. Bảng sơ bộ ở tài liệu 07 ghi "chỉ theo IP" là **sai**, đã sửa |
| A3 | Đổi mật khẩu, khóa hoặc đặt lại mật khẩu thì thu hồi các phiên khác | Có | Có | Giữ | Tương đương |
| A4 | Mật khẩu tạm khi tạo tài khoản | Admin tự gõ (≥ 12 ký tự) | Hệ thống sinh ngẫu nhiên, hiện một lần | Giữ | Của mình tránh được mật khẩu tạm yếu (tiêu chí 2) |
| A5 | **Nhiều tab cùng lúc** | Khóa dùng chung giữa các tab khi làm mới phiên; đăng xuất ở một tab thì các tab khác biết | Chỉ gom trong một tab | **Nâng cấp, ưu tiên cao** | **Lỗi thật của mình** (tiêu chí 3): hai tab làm mới phiên cùng lúc thì tab sau gửi token cũ, server coi là bị đánh cắp và đăng xuất người dùng. Sửa nhỏ, chỉ trong `lib/api.ts` |
| A6 | Hết phiên giữa chừng | Hộp thoại đăng nhập lại, giữ nguyên trang và bản nháp | Đẩy về trang đăng nhập, mất phần đang nhập | Bổ sung | Tiêu chí 1 và 5: bác sĩ đang nhập ghi chú không bị mất |
| A7 | Thông báo lỗi | Mỗi lỗi có mã riêng, giao diện hiện câu tiếng Việt cho từng mã | Server trả câu tiếng Anh, giao diện hiện nguyên câu đó | Nâng cấp | Tiêu chí 5: người dùng Việt đọc được; giữ song ngữ Việt–Anh như web đang có |
| A8 | Độ dài mật khẩu tối thiểu | 12 | 10 | Nâng cấp nhỏ | Tiêu chí 2. Chỉ áp dụng cho lần đổi sau; mật khẩu cũ vẫn đăng nhập được |
| A9 | **Admin đổi vai trò tài khoản** | Admin chỉ quản lý tài khoản bác sĩ; không sửa được admin khác | Admin đổi được mọi vai trò, kể cả tạo tài khoản "bệnh nhân" không gắn hồ sơ, hoặc đổi bệnh nhân thành bác sĩ | **Xung đột** | Tiêu chí 2: đổi bệnh nhân thành bác sĩ là mở quyền xem dữ liệu lâm sàng. Đề xuất ở mục 3 |

### 2.2 Bệnh nhân

| # | Nghiệp vụ | hwolp | PBL6 | Loại | Lý do |
|---|---|---|---|---|---|
| B1 | **Mã bệnh nhân** | Không trùng trong danh sách **của từng bác sĩ** (hai bác sĩ được dùng cùng mã) | Không trùng **trên toàn hệ thống** | **Xung đột → giữ của mình** | Tài khoản bệnh nhân là `bn-<mã>`, nên mã phải duy nhất toàn hệ thống (tiêu chí 1) |
| B2 | **Xóa bệnh nhân** | Xóa hẳn: thay tên thành "[deleted]", xóa ghi chú và file ảnh | Xóa mềm: ẩn đi, bắt nhập lý do, khôi phục được | **Xung đột** | Trái nguyên tắc "không xóa cứng dữ liệu y tế" của nhóm. Đề xuất ở mục 3 |
| B3 | Không xóa khi còn job AI đang chạy | Có | Có | Giữ | Tương đương |
| B4 | Thông tin hồ sơ | Mã, họ tên, năm sinh, giới tính | Thêm ngày sinh, SĐT, email, địa chỉ, người liên hệ khẩn cấp | Giữ | Của mình đầy đủ hơn |
| B5 | Phân trang danh sách | Có | Tải hết một lần | Bổ sung | Tiêu chí 5: khi có vài trăm hồ sơ |
| B6 | Bộ lọc và từ khóa lưu trên địa chỉ trang | Có (tải lại hay gửi link vẫn giữ) | Mất khi tải lại | Bổ sung | Tiêu chí 5 |
| B7 | Hai người sửa một hồ sơ cùng lúc | Khóa dòng khi sửa | Người lưu sau ghi đè | Giữ (chưa làm) | Chỉ bác sĩ phụ trách và chính bệnh nhân (phần liên lạc) được sửa, nên rất hiếm. Ghi lại để làm sau |

### 2.3 Ca chụp

| # | Nghiệp vụ | hwolp | PBL6 | Loại | Lý do |
|---|---|---|---|---|---|
| C1 | **Bấm Tạo ca hai lần** | Mỗi yêu cầu kèm khóa riêng; gửi lại thì trả đúng ca đã tạo | Tạo ra hai ca | Bổ sung | Tiêu chí 3 |
| C2 | Hai job AI chạy cùng lúc cho một ca | Chặn | Chặn | Giữ | Tương đương |
| C3 | **Lý do chưa chạy AI được** hiện trước khi bấm ("Thiếu ADC", "DWI lệch lưới với ADC") | Có | Chỉ báo lỗi sau khi bấm | Nâng cấp | Tiêu chí 5 |
| C4 | Sửa ngày chụp và ghi chú của ca | Có | Chưa có | Bổ sung | Tiêu chí 5: nhập sai thì sửa được, có nhật ký |
| C5 | Xóa ca | Có (xóa hẳn) | Chưa có | Bổ sung, **làm theo kiểu xóa mềm** của mình | Giống B2 |
| C6 | Kiểm tra file NIfTI | Rất kỹ | Kỹ: giới hạn dung lượng, chỉ đọc header (không bị file nén độc), kiểm tra lưới DWI/ADC | Giữ | Đủ cho bài toán của mình |
| C7 | Khóa ảnh sau khi AI đã chạy | Có | Có | Giữ | Tương đương |
| C8 | Trang tổng quan bác sĩ: thẻ đếm theo trạng thái (thiếu ảnh, sẵn sàng, đang xử lý, lỗi), lọc và tìm | Có | Chỉ có trang "Chờ duyệt" | Nâng cấp | Tiêu chí 5. Trùng với "Việc của tôi" trong scope v2 mục 2.3; làm bản cơ bản trước |

### 2.4 Admin

| # | Nghiệp vụ | hwolp | PBL6 | Loại | Lý do |
|---|---|---|---|---|---|
| D1 | Trang tổng quan | Số bác sĩ hoạt động/bị khóa, job chờ/chạy/lỗi, dung lượng đã dùng, worker còn sống | Chưa có (trang Giám sát chỉ có job, worker, model) | Bổ sung | Tiêu chí 6. Thêm các số nghiệp vụ của scope v2 mục 3.1: bệnh nhân, ca, ca chờ duyệt; không hiện thông tin định danh |
| D2 | Cài đặt hệ thống | Bật/tắt nhận job AI mới, giới hạn tải lên, hạn mức dung lượng; hai admin cùng sửa thì người sau được báo | Chưa có | Bổ sung | Tiêu chí 6. "Bật/tắt nhận job" đụng nghiệp vụ AI, xem mục 4 |
| D3 | Nhật ký | Lọc, phân trang | 100 dòng mới nhất | Nâng cấp | Tiêu chí 4: lọc theo người, hành động, khoảng thời gian |
| D4 | Danh sách người dùng | Tìm, lọc đang hoạt động/bị khóa, phân trang | Danh sách đầy đủ | Nâng cấp nhỏ | Tiêu chí 5 |
| D5 | Kiểm tra sức khỏe hệ thống (`/health`) | Có | Chưa có | Bổ sung | Tiêu chí 6; cần cho server demo (việc 3) |

### 2.5 Giao diện chung

| # | Nghiệp vụ | hwolp | PBL6 | Loại |
|---|---|---|---|---|
| E1 | Thông báo nhỏ sau mỗi thao tác ("Đã lưu", "Không lưu được") | Có | Chưa có | Bổ sung |
| E2 | Hộp xác nhận tự thiết kế, nói rõ hậu quả | Có | Dùng hộp `confirm()` mặc định của trình duyệt | Nâng cấp |
| E3 | Khung chờ khi tải (skeleton), trạng thái trống có hướng dẫn, trạng thái lỗi có nút thử lại | Có | Chỉ chữ "Đang tải" | Bổ sung |
| E4 | Kéo thả file ảnh, thanh tiến độ phần trăm | Có | Chọn file, không có tiến độ | Bổ sung |
| E5 | Một trang lỗi không làm trắng cả web | Có | Chưa có | Bổ sung |
| E6 | Tắt animation khi người dùng chọn giảm chuyển động | Có | Có | Giữ |

Phần cảm giác khi dùng (animation, kéo thả) sẽ chấm sau khi chạy thử giao diện hwolp.

### 2.6 Bệnh nhân (cổng riêng)

hwolp không có vai trò bệnh nhân. **Giữ nguyên toàn bộ** cổng bệnh nhân của mình; phần cải thiện nằm ở việc 2.

### 2.7 Thuộc nghiệp vụ nhận diện (của Long), không làm

| Nghiệp vụ hwolp | Ghi chú cho Long |
|---|---|
| Admin chạy lại job lỗi | Mình chỉ có hủy job đang chờ |
| Tự thử lại một lần khi worker lỗi | |
| Tự thu hồi job bị treo, worker gửi tín hiệu sống riêng | Mình có lease; trang Giám sát đếm job treo nhưng chưa tự thu hồi |
| Mỗi model có mã băm checkpoint, phải xác minh mới được dùng | Trùng ý với vòng đời model ở scope v2 mục 3.2 |
| Chống lưu mask trùng khi bấm hai lần | Nằm trong viewer |

## 3. Xung đột (đã chốt 18/12, cả 3 theo đề xuất)

| # | Vấn đề | Đề xuất của mình |
|---|---|---|
| A9 | Admin đổi vai trò tài khoản | Admin **không** được tạo tài khoản bệnh nhân (chỉ bác sĩ cấp từ hồ sơ), **không** đổi tài khoản bệnh nhân sang vai trò khác và ngược lại. Admin vẫn quản lý được admin và bác sĩ như hiện nay |
| B1 | Mã bệnh nhân duy nhất theo bác sĩ hay toàn hệ thống | **Giữ toàn hệ thống** (như hiện nay), vì tài khoản bệnh nhân dùng mã này |
| B2 | Xóa bệnh nhân: xóa hẳn hay xóa mềm | **Giữ xóa mềm** (như hiện nay). "Xóa hẳn" khi bệnh nhân yêu cầu theo luật bảo vệ dữ liệu cá nhân để làm sau, chỉ admin hoặc trưởng khoa làm, có nhật ký |

## 4. Những chỗ đụng phần của Long

Các việc dưới đây thuộc nghiệp vụ cơ bản nhưng chạm vào code hoặc màn hình của Long. **Báo trước khi làm**; nếu Long đang sửa cùng chỗ thì đợi.

| Việc | Đụng vào | Ảnh hưởng có thể có |
|---|---|---|
| C3 Lý do chưa chạy AI được | Đọc danh sách xung bắt buộc của model (`model_registry`) | Chỉ đọc, không sửa. Nếu Long đổi cách khai báo model thì phải cập nhật theo |
| C4, C5 Sửa và xóa ca | Trang ca chụp (`CasePage`), Long đang làm lại trên nhánh `web-workspace` | Dễ xung đột khi gộp. **Đề xuất:** làm phần API trước; giao diện đặt ở trang bệnh nhân (danh sách ca), không sửa `CasePage` |
| E4 Kéo thả tải ảnh | Ô tải ảnh trên trang ca chụp | Như trên. Làm thành component riêng; Long gắn vào trang của Long |
| A6 Đăng nhập lại giữa chừng | Bản sửa mask chưa lưu trong viewer | Hộp thoại đăng nhập lại **giữ** trang, nên nét vẽ chưa lưu không mất. Cần Long thử lại sau khi gộp |
| D2 Bật/tắt nhận job AI mới | API tạo job | Chỉ chặn tạo job mới khi admin tắt; worker và job đang chạy không đổi |

## 5. Thứ tự làm đề xuất

| Đợt | Nội dung | Vì sao trước |
|---|---|---|
| 1 | **A5** (lỗi nhiều tab), **A9** (chặn đổi vai trò, nếu bạn đồng ý), A8 | Lỗi thật và lỗ hổng quyền |
| 2 | Mã lỗi + câu tiếng Việt (A7), thông báo nhỏ (E1), hộp xác nhận (E2), skeleton/trạng thái trống/lỗi (E3), chống trắng trang (E5) | Nền giao diện dùng chung cho mọi trang sau |
| 3 | Ca chụp: C1, C3, C4, C5 | Nghiệp vụ bác sĩ hằng ngày |
| 4 | Bệnh nhân: B5, B6. Trang tổng quan bác sĩ (C8) | |
| 5 | Admin: D1, D3, D4, D5, D2 | |
| 6 | Đăng nhập lại giữa chừng (A6), kéo thả tải ảnh (E4) | Đụng phần của Long nhiều nhất, làm sau cùng |

Mỗi đợt: test cũ phải qua hết, thêm test cho phần mới, ghi quyết định vào `03_web_decisions_log.md`, rồi mới commit.
