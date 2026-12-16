# Kế hoạch: cọ vẽ (#13) và panel Floating (#12)

Cập nhật: 16/12/2026. Long đã duyệt thiết kế; chưa viết code chính thức. Mỗi việc một nhánh và một Draft PR riêng, đều gộp vào `web-demo`:

1. `feat/brush-size` tách từ `web-demo` sau khi PR #7 được gộp.
2. `feat/floating-panels` tách từ `web-demo` sau khi cọ vẽ được nghiệm thu và gộp.
3. Kiểm tra chung trên `web-demo`.

Hai việc gần như độc lập: cọ vẽ nằm ở `Viewer.tsx`, Floating nằm ở `Panel.tsx`, `workspace.ts`, `CasePage.tsx`. Chỉ chung file chữ (`i18n.tsx`) và CSS. **Làm cọ vẽ trước**: nhỏ hơn và dùng hằng ngày khi sửa mask.

## 1. Cọ vẽ (#13)

### Đã kiểm tra trên NiiVue 0.69.0

| Câu hỏi | Kết quả |
|---|---|
| `penSize` nghĩa là gì | Cạnh hình vuông tính bằng voxel, số chẵn bị làm tròn lên số lẻ kế tiếp (2 và 3 đều ra 3 × 3) |
| Số voxel một lần chấm, cọ vuông | 1, 9, 25, 49, 81, 121, 169, 225, 289, 361, 441 cho cỡ 1 đến 21 |
| Có cọ tròn không | **Không.** Công cụ "ellipse" của thư viện là kéo ra một hình, không phải cọ |
| Tự thêm cọ tròn được không | **Được**, không sửa hay nâng cấp thư viện: thay hai hàm `drawPt` và `drawPenLine` trên đối tượng đang dùng, khoảng 15 dòng |
| Thử cọ tròn | Chấm, kéo, tẩy, hoàn tác và chuột thật đều đúng; chỉ chạm 1 lát; ở góc ảnh không tràn |
| Đổi voxel ra vị trí màn hình (cho viền cọ) | Đúng 256/256 voxel khi để thường, khi zoom + kéo, khi lật L⇄R |

Hai hàm này được thư viện đánh dấu nội bộ, nên phiên bản NiiVue phải giữ cố định (đang cố định `0.69.0`) và test phải đếm voxel để phát hiện khi nâng cấp.

### Thiết kế

- **Cỡ:** số lẻ 1–21, thanh trượt bước 2. Mặc định 3, đúng bằng cọ mặc định hiện nay. Cỡ 21 là 42 mm với voxel 2 mm, đủ phủ tổn thương lớn.
- **Không có ô nhập số** (Long đồng ý, 16/12). Thanh trượt có 11 nấc và phím `[` `]` đã tới được mọi cỡ; thêm ô nhập phải xử lý giá trị sai mà không có thêm cỡ nào.
- **Hình:** hai nút Vuông / Tròn. Cọ tròn cỡ 3 là dấu cộng 5 voxel, để khác cọ vuông cỡ 3. Cỡ 1 thì hai hình như nhau.
- **Số đo:** `3 × 3 voxel — 6 × 6 mm`, lấy khoảng cách voxel theo mặt cắt dưới con trỏ. Trên coronal/sagittal hai cạnh có thể khác nhau (ví dụ 6 × 15 mm). Cọ tròn ghi là đường kính danh nghĩa.
- **Viền cọ:** một hình SVG nằm trên canvas, vẽ theo cạnh của đúng các voxel sẽ bị chạm, từ cùng danh sách voxel mà cọ dùng. Không ghi gì vào mask. Luôn hiện khi con trỏ ở trong khung đang sửa, không hiện trên ADC và ô 3D. Cọ và tẩy khác kiểu nét.
- **Phím `[` `]`, E, Ctrl+Z:** hiện chỉ chạy khi focus ở vùng ảnh, nên sau khi bấm nút Tẩy hoặc kéo thanh cỡ cọ thì mất tác dụng, cùng kiểu lỗi với #9. Sửa trong PR này.
- **Ghi nhớ:** cỡ và hình theo tài khoản trong trình duyệt, cùng cách với các lựa chọn hiện có.

### Nghiệm thu

- Đếm từng voxel thêm và xóa cho mọi cỡ, cả hai hình, cả ba mặt cắt, ở mép ảnh; chấm một điểm và kéo liên tục.
- Viền cọ trùng từng voxel thật sự bị tô hoặc tẩy sau zoom, kéo, đổi cỡ cửa sổ, đổi workspace, L⇄R.
- Đổi cỡ hoặc hình không đổi mask. Hoàn tác, cảnh báo chưa lưu, phiên bản nguồn như cũ.
- ADC hiện đúng nét vẽ và không có viền cọ.

## 2. Panel Floating (#12)

### Thiết kế

- **Một cơ chế cho cả hai panel:** thêm `float` vào `PanelMode`, thêm `x`, `y`, `h` vào bố cục của panel. `Panel.tsx` đã dùng chung cho hai bên nên không có hệ thống thứ hai.
- **Viewer không biết gì.** Panel nằm cạnh viewer trong trang, đổi chế độ chỉ đổi CSS. NiiVue không bị tạo lại, canvas không đổi cỡ khi kéo panel.
- **Kéo** bằng thanh tiêu đề, trừ các nút trên đó. **Đổi cỡ** ở mép và góc dưới. Nội dung cuộn riêng như hiện nay.
- **Panel luôn nằm trọn trong vùng ảnh.** Chặt hơn yêu cầu "không kéo hẳn ra ngoài", nhưng đơn giản hơn và nhờ vậy không che được mã ca, phiên bản, thanh sửa, cảnh báo và thanh trạng thái.
- **Cửa sổ nhỏ:** tính lại vị trí mỗi lần vẽ, không lưu. Dưới 1100 px tạm thành Overlay. Cùng nguyên tắc với Push hiện nay: lựa chọn đã lưu không bị ghi đè.
- **Custom** lưu chế độ, đóng/mở, rộng, cao, vị trí. Dữ liệu cũ không có ba số mới thì lấy giá trị mặc định.
- **Khi bắt đầu sửa:** panel trái Overlay tự đóng như cũ; panel Floating giữ nguyên vì bác sĩ đã tự đặt chỗ.
- **Khôi phục:** chọn Reading, Focus hoặc Processing luôn đưa panel về chỗ chuẩn.
- **Không làm:** hút cạnh, hiệu ứng, cửa sổ riêng, Auto-hide.

### Rủi ro

Panel nổi có thể che tổn thương. Vì vậy không preset nào dùng Floating; chỉ có khi bác sĩ tự chọn.

### Nghiệm thu

- Từng panel và cả hai cùng nổi, chồng nhau; panel đang bấm nằm trên.
- Kéo, đổi cỡ, cuộn trên panel không đổi tâm ngắm, lát, W/L, zoom hay nét vẽ.
- Push ↔ Overlay ↔ Floating, Lưu/Cập nhật Custom, tải lại trang, thu nhỏ rồi phóng to cửa sổ, toàn màn hình, DWI | ADC và MPR.
- Canvas của viewer vẫn là một, trước và sau.
