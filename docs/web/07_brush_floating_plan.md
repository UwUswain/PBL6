# Kế hoạch: cọ vẽ (#13) và panel Floating (#12)

Cập nhật: 16/12/2026. Long đã duyệt thiết kế. Cọ vẽ đã được **Long nghiệm thu 12/12** ngày 16/12 (mục 1). và đã gộp (PR #19, `612dcc6`). Floating đã có code, **chờ Long thử tay** (mục 2). Mỗi việc một nhánh và một Draft PR riêng, đều gộp vào `web-demo`:

1. `feat/brush-size` tách từ `web-demo` sau PR #7 và bản sửa #16 (`7a43ef5`).
2. `feat/floating-panels` tách từ `web-demo` sau cọ vẽ và bản sửa #18 (`a0da36a`).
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
- **Phím `[` `]`, E, Ctrl+Z:** chạy ở mọi chỗ khi đang sửa, trừ ô nhập chữ và khi menu mở. Trước đây bấm nút Tẩy hay kéo thanh cỡ cọ xong là mất tác dụng, cùng kiểu lỗi với #9. Bộ gõ Telex đổi `[` `]` thành `ơ` `ư`, nên hai chữ này cũng được nhận.
- **Ghi nhớ:** cỡ và hình theo tài khoản trong trình duyệt, cùng cách với các lựa chọn hiện có.

### Đã làm thế nào

- `webapp/frontend/src/lib/brush.ts` giữ toàn bộ phần cọ. **Một danh sách voxel dùng cho cả việc tô và viền**, và viền dùng đúng hàm đổi chuột ra voxel của NiiVue, nên hai thứ không thể lệch nhau.
- Viền vẽ lại sau mỗi lần NiiVue vẽ, nên tự đi theo zoom, kéo, L⇄R, đổi bố cục và đổi cỡ cửa sổ mà không cần nhích chuột.
- **Sửa thêm một lỗi của thư viện:** nét kéo bỏ sót điểm cuối, nên chỗ con trỏ dừng lại không được tô. Nay được tô.
- Kết quả: 78/78 kiểm tra trên hai ảnh (một ảnh đều, một ảnh nghiêng, đổi trục, voxel 1,5 × 2 × 4 mm). Cố tình làm viền lệch một voxel thì 24 kiểm tra trượt, tức test bắt được lỗi này.

### Nghiệm thu tay của Long (16/12): 12/12 PASS

A1 viền cọ, A2 cỡ và hình, A3 độ chính xác khi chấm, A4 kéo nhanh + tẩy + hoàn tác, B1 zoom/kéo/đổi cỡ cửa sổ, B2 L⇄R, B3 ba mặt cắt, B4 mép ảnh và ADC (thử lại bốn ý: ADC chỉ để đối chiếu, mép khối ảnh, chuột rời ảnh, ô 3D), C1 phím tắt và UniKey, C2 Workspace và B-safety, C3 lưu lỗi rồi lưu lại, C4 ghi nhớ.

Hành vi đã chốt: chỉ sửa trên DWI; ADC hiện cùng mask để đối chiếu, không có viền cọ và không sửa được.

### Ràng buộc với NiiVue 0.69.0

- `drawPt` và `drawPenLine` là hàm nội bộ. Trong 0.69.0 chỉ phần xử lý chuột gọi chúng (mỗi hàm một chỗ), nên thay trên một đối tượng không ảnh hưởng chức năng khác đang dùng.
- Khi nâng cấp NiiVue phải chạy lại bộ test `brush` (đếm voxel). Nếu hàm bị đổi tên, cọ âm thầm về hình vuông của thư viện; test sẽ trượt.
- Nét kéo tô cả điểm cuối. Vì vậy một nét 3 voxel rộng trong test `link` thêm 5 × 3 = 15 voxel thay vì 4 × 3 = 12.

### Lỗi JavaScript chỉ có ở dev server

`Cannot read properties of null (reading 'style')`: React StrictMode mount trang hai lần ở dev. Lần đầu bị hủy khi NiiVue còn khởi tạo, canvas đã rời trang nên không còn thẻ cha để đặt màu nền. Bản build thật chỉ mount một lần; bài `smoke` chạy trên bản build, không lọc lỗi nào và không thấy lỗi. Về lý thuyết bản thật gặp được nếu rời trang đúng lúc NiiVue đang khởi tạo; khi đó viewer đã bị bỏ nên không ảnh hưởng gì.

### Thử tay (ca `ZZTEST`)

1. Bấm Sửa vùng khoanh, đưa chuột vào DWI: thấy viền cọ. Sang ADC: viền biến mất.
2. Kéo thanh Cỡ cọ từ đầu đến cuối, đổi Vuông / Tròn: viền và số voxel, mm đổi theo, vùng khoanh không đổi.
3. Cỡ 1: bấm một cái, chỉ một voxel được tô. Cỡ 9 tròn: vùng được tô trùng viền.
4. Kéo nhanh một nét: liền mạch, tô tới đúng chỗ dừng. Chọn Tẩy: viền thành nét đứt, tẩy đúng trong viền.
5. Bấm nút Tẩy hoặc kéo thanh cỡ cọ, rồi dùng ngay `[` `]`, E, Ctrl+Z. Thử cả khi bật UniKey. Gõ `[` `]` trong ô ghi chú thì chỉ ra chữ.
6. Zoom, kéo ảnh, L⇄R, đổi Workspace, phóng to coronal và sagittal: viền vẫn trùng chỗ được tô.
7. Lưu, tải lại trang, sửa tiếp: cỡ và hình cọ như lần trước.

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
- **Cửa sổ nhỏ:** CSS tự kéo panel vào trong, không lưu. Dưới 1100 px tạm thành Overlay. Cùng nguyên tắc với Push hiện nay: lựa chọn đã lưu không bị ghi đè.
- **Custom** lưu chế độ, đóng/mở, rộng, cao, vị trí. Dữ liệu cũ không có ba số mới thì lấy giá trị mặc định.
- **Khi bắt đầu sửa:** panel trái Overlay tự đóng như cũ; panel Floating giữ nguyên vì bác sĩ đã tự đặt chỗ.
- **Khôi phục:** chọn Reading, Focus hoặc Processing luôn đưa panel về chỗ chuẩn.
- **Không làm:** hút cạnh, hiệu ứng, cửa sổ riêng, Auto-hide.

### Đã chốt thêm sau khi đọc lại code (16/12)

- **Giữ panel trong vùng ảnh chỉ bằng CSS.** Panel nổi đặt `position: absolute` trong ô `stage` của grid, `left: clamp(0px, x, 100% - rộng)`, tương tự cho `top` và chiều cao. Đã thử riêng: vị trí quá xa, số âm, cửa sổ thu nhỏ hơn cả panel đều nằm trọn bên trong; phóng to lại thì panel về đúng chỗ cũ vì số đã lưu không đổi; viewer không đổi cỡ. Không cần tính lại bằng JS khi đổi cỡ cửa sổ.
- **Dấu "đã đổi" của Workspace.** Bố cục được so bằng cả chuỗi JSON. Nếu `x`, `y`, `h` nằm trong đó thì panel từng nổi rồi đưa về Push vẫn bị báo là đã đổi mãi. Chỉ so ba số này khi chế độ là `float`.
- **Dữ liệu cũ:** `parseWorkspace` hiện coi thiếu trường là hỏng và xóa luôn Custom. Phải điền giá trị mặc định cho `x`, `y`, `h`, nếu không người dùng mất Custom sau khi cập nhật.
- **Quay về bản cũ:** bản web cũ gặp `float` sẽ về Reading và bỏ Custom. Chấp nhận được; chỉ mất bố cục, không mất dữ liệu bệnh nhân.
- **Với cọ vẽ:** viền tắt khi chuột ra khỏi ảnh sang panel, vì cả hai cùng dựa vào sự kiện rời chuột. Nét đang kéo mà đi vào panel thì kết thúc ở mép, giống khi ra khỏi ảnh hiện nay. Cần test riêng hai điều này.
- **Thứ tự xếp chồng** dùng lại `front` đang có; kéo panel dùng `setPointerCapture` như mép panel hiện nay nên sự kiện không lọt xuống ảnh.
- **Phụ thuộc:** chỉ cần `web-demo` sau khi cọ vẽ được gộp; không cần thư viện mới. Phần chung với cọ vẽ: `i18n.tsx`, `index.css`.

### Đã làm thế nào

- `workspace.ts`: chế độ `float`, ba số `x`, `y`, `h`, và `dragFloat()` là hàm thuần tính mọi kiểu kéo. `Panel.tsx`: một đoạn xử lý chuột dùng chung cho thanh tiêu đề, bốn cạnh và bốn góc, cho cả hai panel.
- **Kéo panel không làm viewer vẽ lại lần nào** (đếm lệnh WebGL = 0), canvas không đổi cỡ và không bị tạo lại.
- Kéo mép nào thì mép đối diện đứng yên. Rộng như giới hạn cũ (trái 250–460, phải 300–560), cao từ 300 px tới hết vùng ảnh.
- Bàn phím: chọn tiêu đề panel rồi dùng phím mũi tên để di chuyển, Shift + mũi tên để đổi cỡ.
- Di chuyển chỉ lưu vị trí, đổi cỡ chỉ lưu cỡ. Nhờ vậy dời một panel đang bị cửa sổ nhỏ ép lại không làm mất cỡ đã chọn.
- **Thêm so với thiết kế:** dòng cảnh báo "đang ẩn vùng khoanh" nằm trong vùng ảnh nên panel nổi có thể che; nay luôn nằm trên panel. Trong panel thấp, phần chân (form duyệt) tự cuộn để nút không bị cắt.

- Kết quả trên `fb2c849`: 69/69 kiểm tra riêng, 4/4 toàn màn hình thật, 78/78 cọ vẽ, 345/345 regression.

### Nghiệm thu tay và đổi cỡ 8 hướng

Long nghiệm thu bản `fb2c849` ngày 16/12: **12/12 PASS**, và đề nghị thêm mép trên cùng hai góc trên.

- Đã thêm ba hướng đó. Kéo mép trên thì mép dưới đứng yên; kéo góc thì hai cạnh đối diện đứng yên.
- Vùng nắm phía trên chỉ lấn 4 px vào lề thanh tiêu đề (góc phải 6 px), nên không đè lên nút nào. Phần còn lại của thanh vẫn dùng để kéo panel.
- Shift + mũi tên vẫn đổi cỡ từ mép phải và mép dưới như trước.
- Kiểm tra tự động: 89/89 riêng (thêm 20), 52/52 Workspace, 4/4 toàn màn hình thật, 10/10 trạng thái, 8/8 smoke.

Long thử phần mới trên `15bb3f7` ngày 16/12: **6/6 PASS** (mép trên, hai góc trên, kéo và các nút, nét chưa lưu, Custom). Các bước:

1. Kéo panel ra giữa ảnh, kéo mép trên lên và xuống: mép dưới đứng yên, dừng ở đỉnh vùng ảnh và ở cỡ thấp nhất.
2. Kéo góc trên trái, trên phải: con trỏ chéo đúng hướng, góc đối diện đứng yên.
3. Kéo thanh tiêu đề và bấm bốn nút Push, Overlay, Floating, ✕: như trước, không bị đổi cỡ nhầm.
4. Có nét chưa lưu, đổi cỡ từ mép trên: nét còn, Ctrl+Z chạy. Lưu Custom, tải lại trang: cỡ và chỗ như cũ.

### Giới hạn

- Panel nhỏ nằm trọn dưới panel lớn thì không bấm vào được. Bấm nút của nó trên đầu trang hai lần (đóng, mở) để đưa lên trên, hoặc kéo panel lớn ra.
- Vị trí tính từ góc trên trái vùng ảnh. Panel kia chuyển sang Push thì vùng ảnh hẹp lại và panel nổi dời theo.
- Chú thích ảnh ("DWI · Axial", W/L) nằm trong vùng ảnh nên vẫn có thể bị che, giống Overlay.
- Chưa thử màn hình cảm ứng và bút.

### Thử tay (ca `ZZTEST`)

1. Mở panel Dữ liệu & AI, bấm nút thứ ba trên thanh tiêu đề: panel nổi lên. Kéo thanh tiêu đề đi khắp vùng ảnh, ném mạnh ra ngoài: panel dừng ở mép, không mất. Làm lại với panel Kết quả.
2. Kéo mép trái, phải, dưới và hai góc dưới: cỡ đổi theo chuột, ảnh phía sau không giật, không đổi cỡ.
3. Cho cả hai panel nổi và chồng lên nhau: bấm panel nào thì panel đó lên trên.
4. Lăn chuột, bấm, kéo chuột phải trên panel: lát, tâm ngắm, W/L không đổi. Nội dung dài thì panel tự cuộn.
5. Lưu thành Custom. Dời panel: tên có dấu •. Về Reading rồi chọn lại Custom, tải lại trang: vị trí và cỡ như lúc lưu.
6. Đổi Push → Overlay → Floating: panel về lại chỗ cũ. Custom bạn đã lưu từ trước hôm nay vẫn còn.
7. Thu nhỏ cửa sổ: panel luôn nằm trong vùng ảnh; rất hẹp (dưới 1100 px) thì tạm thành Overlay và có ghi rõ. Phóng to lại: về chỗ cũ.
8. Bấm ⛶ và Esc khi panel đang nổi. Thử cả bố cục MPR và 4 ô có 3D.
9. Sửa vùng khoanh, rê cọ từ ảnh vào panel: viền cọ biến mất. Vẽ một nét rồi dời, đổi cỡ, đóng mở panel: nét còn nguyên, Ctrl+Z vẫn chạy. Kéo một nét chạy vào panel: nét dừng ở mép.
10. Gõ `[ ] e` trong ô ghi chú ở panel Kết quả (form duyệt): chỉ ra chữ.
11. Đang có nét chưa lưu: bấm ← thì có hỏi. F12 → Network → Offline, bấm Lưu: báo lỗi, nét còn. Bật lại, Lưu: thêm đúng một phiên bản.
12. Thử trên màn hình 1366 × 768 và cho biết cảm giác chung: cỡ mặc định, độ dễ nắm mép, nút trên thanh tiêu đề.

### Rủi ro

Panel nổi có thể che tổn thương. Vì vậy không preset nào dùng Floating; chỉ có khi bác sĩ tự chọn.

### Nghiệm thu

- Từng panel và cả hai cùng nổi, chồng nhau; panel đang bấm nằm trên.
- Kéo, đổi cỡ, cuộn trên panel không đổi tâm ngắm, lát, W/L, zoom hay nét vẽ.
- Push ↔ Overlay ↔ Floating, Lưu/Cập nhật Custom, tải lại trang, thu nhỏ rồi phóng to cửa sổ, toàn màn hình, DWI | ADC và MPR.
- Canvas của viewer vẫn là một, trước và sau.
