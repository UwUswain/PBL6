# Workspace cho trang đọc ca chụp

Cập nhật: 15/12/2026. Nhánh `web-workspace`, gộp vào `web-demo` sau khi Long thử tay và duyệt.

## 1. Trạng thái

| Hạng mục | Code | Test tự động và trình duyệt | Thử tay |
|---|---|---|---|
| Application Shell: một màn hình, không cuộn trang | Xong | PASS | Chưa |
| DWI \| ADC song song (mặc định), giữ MPR và các bố cục cũ | Xong | PASS | Chưa |
| Panel phải: tóm tắt cố định + Tổn thương, Phiên bản, Atlas | Xong | PASS | Chưa |
| Panel trái gọn: trạng thái ảnh, chạy AI, lịch sử gập lại | Xong | PASS | Chưa |
| Dropdown: Reading, Focus, Processing, Custom | Xong | PASS | Chưa |
| Kéo đổi độ rộng hai panel | Xong | PASS | Chưa |
| Cấu hình deploy (`webapp/deploy/`) | Xong | PASS trên máy, bộ container riêng | Chưa mở ra Internet |
| Floating, Auto-hide | Không làm đợt này | – | – |

"PASS" là do test chạy, không thay cho thử tay.

## 2. Cách hoạt động

- **Viewer không bao giờ bị tạo lại khi đổi bố cục.** Panel là phần tử cạnh viewer trong CSS grid; đóng là ẩn đi, không gỡ khỏi trang. Nhờ vậy tâm ngắm, lát, W/L và nét vẽ chưa lưu còn nguyên.
- **`webapp/frontend/src/lib/workspace.ts`** giữ toàn bộ luật bố cục, không biết gì về ca chụp:
  - `current`: bố cục đang dùng. `custom`: chỉ đổi khi bấm Lưu/Cập nhật/Xóa Custom.
  - `effective()`: thứ thật sự vẽ ra, tính từ `current`, cửa sổ và trạng thái tạm. **Không lưu**, nên cửa sổ hẹp hay lúc sửa mask không ghi đè lựa chọn của bác sĩ.
- Vùng ảnh còn dưới 800 px thì panel Push tạm thành Overlay; rộng thêm 40 px mới trở lại, để không nhấp nháy.
- Cấu hình lưu trong trình duyệt theo từng tài khoản (`workspace:<id>`). Dữ liệu lưu bị hỏng thì về Reading.
- **AI chạy xong không tự đổi phiên bản đang xem.** Chỉ hiện "Kết quả mới vN · Xem". Ngoại lệ: kết quả đầu tiên của ca.
- Ca chưa có kết quả: panel trái tự mở, kết quả đầu tiên về thì trở lại như cũ. Trạng thái này không lưu.
- DWI và ADC là hai khung NiiVue, đồng bộ theo tọa độ mm; W/L tách riêng. Chỉ vẽ trên DWI, ADC hiện nét vẽ theo.

## 3. Khác với kế hoạch ban đầu

| Thay đổi | Lý do |
|---|---|
| Processing mở panel trái dạng Push | Ở 1920 px não chỉ nhỏ đi một chút; Overlay che nửa ảnh DWI |
| Không có Link/Unlink zoom | Hai khung luôn đồng bộ; chưa ai cần tách |
| ADC không có nút phóng to riêng | Xem ADC lớn bằng bố cục MPR hoặc 1 ô |
| Nginx kiểm tra đăng nhập trước khi nhận file upload | API chỉ kiểm tra sau khi nhận xong cả file; người lạ có thể làm đầy ổ đĩa |
| Không dùng `Caddy` hay mở cổng trên VM | Funnel dùng được cho cả laptop và VM, nên chỉ cần một cấu hình |

## 4. Giới hạn đã biết

- Nút Back của trình duyệt không bị chặn khi đang sửa mask (có từ trước).
- Atlas: **giữ nguyên thuật toán**. Đã kiểm tra trái/phải nhất quán trên 250 ca ISLES; **độ chính xác định vị vùng não chưa được xác minh**.
- Cấu hình workspace không đi theo tài khoản sang máy khác.
- Fullscreen thật chỉ thử được bằng tay (trình duyệt test không cho phép).

## 5. Thử tay trước khi gộp

1. Mở một ca có kết quả: thấy DWI | ADC, panel Kết quả bên phải, không phải cuộn trang.
2. Bấm, lăn chuột, phóng to ở mỗi khung: khung kia đi theo. Chuột phải đổi W/L: khung kia đứng yên.
3. Đổi Reading → Focus → Processing: tâm ngắm và lát không đổi.
4. Kéo mép hai panel, Lưu thành Custom, đổi sang Focus rồi về Custom, tải lại trang.
5. Sửa vùng khoanh, vẽ vài nét, đổi Workspace và kéo panel: nét vẽ còn nguyên. Lưu thành phiên bản mới.
6. Đang xem bản cũ thì chạy AI: bản đang xem không đổi, có thông báo kết quả mới.
7. So sánh hai phiên bản, mở tab Atlas, duyệt, xuất PDF.
8. Bấm ⛶ để vào toàn màn hình rồi Esc.
9. Tạo ca mới từ đầu: tải DWI, ADC, FLAIR, chạy AI.
10. Thử trên màn hình 1366×768.
