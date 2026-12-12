# Stroke MRI: bối cảnh dự án để thiết kế giao diện

Cập nhật: 10/12/2026. File này tự đủ: người hoặc công cụ thiết kế chỉ cần đọc nó là làm được UI, không cần xem mã nguồn.

## 1. Sản phẩm là gì

**Stroke MRI** là web hỗ trợ bác sĩ đọc ảnh MRI não của bệnh nhân **nhồi máu não** (đột quỵ do tắc mạch). AI tự khoanh vùng tổn thương trên ảnh, đo thể tích và cho biết tổn thương nằm ở vùng não nào. Bác sĩ xem lại, sửa nếu cần, rồi duyệt. Bệnh nhân chỉ thấy kết quả đã duyệt, kèm lời giải thích dễ hiểu.

Đây là đồ án đại học, đang phát triển thành một web hoàn chỉnh có nghiệp vụ thật. Hiện chỉ dùng dữ liệu giả và ảnh nghiên cứu công khai (bộ ISLES-2022), chưa dùng để chẩn đoán thật.

**Luồng chính:** bác sĩ tạo hồ sơ bệnh nhân → tạo ca chụp → tải ảnh MRI → chạy AI (vài giây) → xem và sửa vùng khoanh → duyệt, kèm lời nhắn → bệnh nhân đăng nhập và đọc kết quả.

## 2. Người dùng

| Vai trò | Họ cần gì | Giao diện nên thế nào |
|---|---|---|
| **Bác sĩ** | Đọc ảnh nhanh, chính xác; so sánh, sửa, duyệt kết quả | Nhiều thông tin, gọn, ảnh càng lớn càng tốt; dùng trên máy tính |
| **Bệnh nhân** | Hiểu kết quả của mình mà không hoảng sợ | Chữ to, ít nội dung mỗi màn hình, lời nhẹ nhàng; dùng trên điện thoại. Có thể lớn tuổi |
| **Admin** | Quản lý tài khoản, theo dõi hệ thống, chấm điểm các model AI | Bảng số liệu rõ, dễ so sánh; không xem dữ liệu lâm sàng |

Không có đăng ký công khai: admin cấp tài khoản cho bác sĩ, bác sĩ cấp cho bệnh nhân.

## 3. Các màn hình hiện có

**Khung chung:** thanh trên cùng cao 48px (logo, tên, người đang đăng nhập, nút Màu sắc, VI/EN, Đăng xuất) và menu bên trái rộng 208px. Trên điện thoại, menu thành hàng ngang dưới thanh trên cùng.

### Chung
- **Đăng nhập:** nửa trái nền tối, có ảnh lát cắt não và thanh kéo để xem 24 lát, vùng nhồi máu tô đỏ; nửa phải là form. Tiêu đề "Khoanh vùng nhồi máu não trên MRI".
- **Đổi mật khẩu:** bắt buộc ở lần đăng nhập đầu.

### Bác sĩ (menu: Bệnh nhân, Chờ duyệt)
- **Bệnh nhân của tôi:** ô tìm kiếm, nút "Hồ sơ đã xóa", nút "Thêm bệnh nhân"; bảng: bệnh nhân, năm sinh, giới tính, SĐT, số ca chụp, ngày tạo.
- **Hồ sơ bệnh nhân:** form tạo ca chụp (ngày chụp, ghi chú); bảng các ca chụp; cột phải là thông tin cá nhân và tài khoản bệnh nhân.
- **Chờ duyệt:** bảng các ca AI đã chạy xong, đang chờ bác sĩ.
- **Ca chụp (màn hình quan trọng nhất, nền tối, 3 cột):**
  - *Trái:* "1. Ảnh MRI" (DWI, ADC bắt buộc tùy model; FLAIR tùy chọn) và "2. Chạy AI" (chọn model, nút chạy, các lần chạy gần nhất).
  - *Giữa:* viewer 4 ô: Coronal, Sagittal, Axial và não 3D, đồng bộ bằng dấu chữ thập vàng. Công cụ: đổi ảnh nền DWI/ADC/FLAIR, ẩn/hiện vùng khoanh, độ đậm, nhảy tới lát có tổn thương, quy ước trái–phải, sửa vùng khoanh (cọ, tẩy, cỡ cọ, hoàn tác), xuất PDF.
  - *Phải:* "3. Kết quả" (mỗi phiên bản có model, thể tích mL, số ổ, bán cầu, vùng não; nút Xem, So sánh, Tải mask) và "4. Duyệt" (chọn phiên bản, lời nhắn cho bệnh nhân, nút Duyệt).
  - Menu trái ở trang này thu lại còn biểu tượng để ảnh rộng hơn.

### Bệnh nhân (menu: Kết quả của tôi, Hồ sơ của tôi)
- **Kết quả của tôi:** danh sách thẻ, mỗi thẻ một lần chụp đã duyệt.
- **Chi tiết kết quả:** não 3D xoay được, có nút góc nhìn (bên trái, bên phải, phía trước, từ trên xuống); bên cạnh là lời giải thích: hình này cho thấy gì, tóm tắt, vùng não liên quan, lời nhắn của bác sĩ, những điều cần biết, câu hỏi nên hỏi bác sĩ.
- **Hồ sơ của tôi:** xem thông tin, tự sửa thông tin liên lạc.

### Admin (menu: Tài khoản, Nhật ký, Đánh giá model, Giám sát)
- **Tài khoản:** form tạo; bảng người dùng; khóa, mở khóa, đặt lại mật khẩu.
- **Nhật ký:** bảng ai làm gì, lúc nào, kết quả, IP.
- **Đánh giá model:** chọn bộ ca và các model cần chấm; bảng điểm Dice (độ trùng khớp với nhãn chuyên gia, từ 0 đến 1, càng cao càng tốt), trung vị, HD95, lệch thể tích, F1, giây/ca; mở từng dòng để xem chi tiết.
- **Giám sát:** số job đang chờ, đang chạy, xong, lỗi; bảng worker, model và job gần đây.

## 4. Trạng thái cần có màu và nhãn riêng

| Nhãn | Nghĩa | Màu |
|---|---|---|
| Thiếu ảnh, Sẵn sàng chạy | Chưa chạy AI | Xám |
| Đang chờ, Đang chạy AI | AI đang xử lý | Xanh thông tin |
| Chờ bác sĩ duyệt | Cần bác sĩ làm tiếp | Hổ phách |
| Đã duyệt, Xong, Đang hoạt động | Hoàn tất, tốt | Xanh lá |
| Lỗi, Đã khóa | Có vấn đề | Đỏ |

Mỗi màn hình cũng cần trạng thái đang tải, trống, lỗi và nút bị khóa.

## 5. Hệ màu

| Token | Nền sáng | Nền tối | Dùng cho |
|---|---|---|---|
| `--color-primary` | `#2563EB` | `#60A5FA` | Nút chính, liên kết, vạch đánh dấu trang đang mở |
| `--color-secondary` | `#0D9488` | `#2DD4BF` | Mục đang được chọn hoặc đang xem |
| `--color-accent` | `#38BDF8` | `#38BDF8` | Thanh tiến trình AI, thanh kéo lát cắt |
| `--color-background` | `#F8FAFC` | `#0B1120` | Nền trang |
| `--color-surface` | `#FFFFFF` | `#111A2C` | Thẻ, bảng, thanh trên cùng, menu |
| `--color-text-primary` | `#0F172A` | `#F1F5F9` | Chữ chính |
| `--color-text-secondary` | `#64748B` | `#94A3B8` | Chữ phụ |
| `--color-border` | `#E2E8F0` | `#26334A` | Viền, đường chia |
| `--color-success` | `#16A34A` | `#4ADE80` | Thành công |
| `--color-warning` | `#D97706` | `#FBBF24` | Cảnh báo |
| `--color-error` | `#DC2626` | `#F87171` | Lỗi |
| `--color-info` | `#0284C7` | `#38BDF8` | Thông tin, đang chạy |

- Xanh lá `#16A34A` và hổ phách `#D97706` làm chữ trên nền trắng chưa đủ tương phản AA, nên phần chữ phải đậm hơn mã gốc.
- Người dùng đổi được màu chính (Xanh y tế, Ngọc, Đỏ, Xám than) và nền (Tự động, Sáng, Tối). Thiết kế phải dùng token, không ghi cứng mã màu.

## 6. Chữ và hình khối

- Font **IBM Plex Sans** (đủ dấu tiếng Việt). Cỡ chữ: thân 14px, tiêu đề trang 28px nét thường, tiêu đề thẻ 16px đậm. Trang bệnh nhân: thân 16px.
- Phong cách gần IBM Carbon: bo góc 2px, viền mảnh, bóng rất nhẹ, ô nhập nền xám nhạt có gạch chân.
- Chuyển động ngắn (khoảng 0,15–0,3 giây), tắt khi người dùng chọn giảm chuyển động.

## 7. Quy tắc bắt buộc

1. **Vùng tổn thương luôn màu đỏ, ảnh MRI luôn trên nền đen**, dù chọn bảng màu nào. Không phủ hiệu ứng màu lên ảnh y khoa.
2. Màn hình bác sĩ có kết quả AI phải luôn hiện dòng: "Kết quả do AI tạo ra, chỉ để tham khảo. Không dùng thay cho chẩn đoán của bác sĩ."
3. Bệnh nhân chỉ thấy kết quả bác sĩ đã duyệt. Trang bệnh nhân không nói tiên lượng, không ghi phần trăm não bị ảnh hưởng, không so kích thước tổn thương với đồ vật.
4. Hai ngôn ngữ Việt và Anh; tiếng Việt là mặc định. Nhãn phải còn vừa khi đổi ngôn ngữ.
5. Đạt WCAG 2.2 AA: đủ tương phản, dùng được bằng bàn phím, không chỉ dùng màu để báo trạng thái.
6. Chạy tốt ở 1440px và 390px, không tràn ngang.
7. Không bịa số liệu, đánh giá của người dùng, logo đối tác hay chứng nhận.

## 8. Dự kiến thêm (chưa có, chưa chốt hết)

- **Bác sĩ:** trang chủ "Việc của tôi" theo từng bước xử lý, ca khẩn lên đầu; tiền sử, thuốc, dị ứng; điểm NIHSS và giờ khởi phát; so sánh hai lần chụp; báo cáo có ký duyệt; hội chẩn; lịch khám.
- **Bệnh nhân:** nhắn tin với bác sĩ (kèm nhắc gọi 115 khi khẩn cấp), đặt lịch tái khám, thông báo, tải PDF, kiến thức về đột quỵ.
- **Admin:** bảng thống kê, duyệt model trước khi đưa vào dùng, cài đặt hệ thống.

Nếu thiết kế các phần này, hãy ghi rõ là đề xuất.

## 9. Ràng buộc kỹ thuật

- React 19, TypeScript, Vite; **CSS thuần với biến CSS**, không dùng Tailwind hay thư viện component.
- Viewer ảnh là thư viện NiiVue vẽ trên một canvas WebGL: đổi được khung, nút và bố cục quanh nó; không thiết kế lại hình bên trong.
- Kết quả thiết kế hữu ích nhất: ảnh màn hình hoặc HTML/CSS cho từng trang, ở cả nền sáng và nền tối.

## 10. Dữ liệu mẫu để điền vào thiết kế

Dữ liệu giả, dùng thoải mái:

- Bệnh nhân: Nguyễn Văn Demo, mã BN0121, nam, sinh 12/05/1960, Đà Nẵng. Bác sĩ: BS Demo.
- Kết quả: 4,54 mL, 1 ổ, bán cầu phải, tiểu não phải 90%, thùy chẩm phải 8%.
- Model: SegResNet (mặc định, Dice 0,607), SwinUNETR (0,623), MedNeXt (0,564), đo trên 50 ca.
