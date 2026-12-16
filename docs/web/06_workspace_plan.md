# Workspace cho trang đọc ca chụp

Cập nhật: 16/12/2026. Đã gộp vào `web-demo` ngày 16/12 (PR #7, `a5041d2`).

## 1. Trạng thái

| Hạng mục | Code | Test tự động và trình duyệt | Thử tay |
|---|---|---|---|
| Application Shell: một màn hình, không cuộn trang | Xong | PASS | Chưa báo riêng |
| DWI \| ADC song song (mặc định), giữ MPR và các bố cục cũ | Xong | PASS | PASS (Long, 15/12) |
| Panel phải: tóm tắt cố định + Tổn thương, Phiên bản, Atlas | Xong | PASS | PASS (Long, 15/12); tab Atlas chưa báo riêng |
| Panel trái gọn: trạng thái ảnh, chạy AI, lịch sử gập lại | Xong | PASS | PASS (Long, 15/12) |
| Dropdown: Reading, Focus, Processing, Custom | Xong | PASS | PASS (Long, 15/12) |
| Kéo đổi độ rộng hai panel | Xong | PASS | PASS (Long, 15/12) |
| [#8](https://github.com/UwUswain/PBL6/issues/8) Lăn chuột bị zoom | Đã sửa | PASS | PASS (Long, 16/12) |
| [#9](https://github.com/UwUswain/PBL6/issues/9) Phím `?` | Đã sửa (lần 2); hướng dẫn ghi `Shift + / (?)` | PASS | PASS (Long, 16/12) |
| [#10](https://github.com/UwUswain/PBL6/issues/10) Nút Back làm mất nét vẽ | Đã sửa | PASS, gồm Alt+Left và Fullscreen thật | PASS (Long, 16/12) |
| [#11](https://github.com/UwUswain/PBL6/issues/11) Zoom chung / tách riêng DWI, ADC | Xong | PASS | PASS (Long, 16/12) |
| [#14](https://github.com/UwUswain/PBL6/issues/14) Lưu lỗi làm mất nét vẽ | Xong phần lỗi mạng và lỗi máy chủ; còn lại ở [#15](https://github.com/UwUswain/PBL6/issues/15) | PASS | PASS phần mất mạng và lưu lại (Long, 16/12) |
| Cấu hình deploy (`webapp/deploy/`) | Xong | PASS trên máy, bộ container riêng | Chưa mở ra Internet |
| [#16](https://github.com/UwUswain/PBL6/issues/16) Mask tải về không mở được ở phần mềm khác | Đã sửa và gộp (PR #17, `7a43ef5`) | PASS, gồm 3D Slicer 5.10.0 | – |
| [#13](https://github.com/UwUswain/PBL6/issues/13) Cọ vẽ | Đã gộp (PR #19, `612dcc6`), xem `07_brush_floating_plan.md` | PASS | PASS 12/12 (Long, 16/12) |
| [#18](https://github.com/UwUswain/PBL6/issues/18) Ca đã sửa vẫn báo "Đang chạy AI" và biến mất khỏi danh sách chờ duyệt | Đã sửa và gộp (PR #20, `a0da36a`) | PASS | – |
| [#12](https://github.com/UwUswain/PBL6/issues/12) Floating | Đã gộp (PR #24, `dae9335`), xem `07_brush_floating_plan.md` | PASS | PASS 12/12 trên `fb2c849` và 6/6 phần đổi cỡ 8 hướng trên `15bb3f7` (Long, 16/12) |
| Auto-hide | Không làm | – | – |

"PASS" ở cột test là do test chạy, không thay cho thử tay. Lượt thử tay 1: 21/25. Lượt 2: 7/8, còn #9. Lượt 3: 8/8, trên `0108e4d`; sau đó chỉ có `1c273bc`.

Trên commit code cuối `1c273bc`: 345/345 kiểm tra trên trình duyệt (17 bộ); TypeScript, ESLint, build không lỗi. Bộ deploy chạy trên máy, ở `9631981`: 8/8 kiểm tra truy cập, đủ luồng đăng nhập → upload → AI → lưu bản sửa → gia hạn phiên.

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
| Link/Unlink zoom làm sau, thành nút "Zoom chung" | Đồng bộ nằm gọn trong một hàm nên thêm ít code. Rời bố cục DWI \| ADC thì trở về zoom chung, vì khung ADC được tạo lại |
| Tắt toàn bộ phím tắt riêng của NiiVue | Chúng chạy song song với phím của web: M làm lăn chuột thành zoom, V đổi mặt cắt, `?` hiện thông báo của thư viện |
| Chuyển `BrowserRouter` sang `createBrowserRouter` | Chỉ loại router này có `useBlocker`. Không chèn mục giả vào lịch sử trình duyệt |
| `index.html` gửi kèm `Cache-Control: no-cache` | Trước đó trình duyệt có thể giữ bản cũ sau khi cập nhật |
| Phím `?` chạy ở mọi chỗ trên trang, trừ ô nhập chữ và khi menu đang mở | Bấm vào tab hay phiên bản thì focus ở lại đó; luật cũ bỏ qua phím này và test cũ còn ghi đó là đúng |
| Chống bản trùng bằng cách so voxel, không thêm mã cho mỗi lần lưu | Không phải đổi API. So cả file thì sai, vì worker ghi lại phần đầu file. Chỉ xét phiên bản **mới hơn lúc bắt đầu sửa**: nếu không, một bản cũ giống hệt sẽ bị nhận nhầm là bản vừa lưu, còn bản mới thì không được lưu |
| Khóa vẽ trong lúc đang lưu | Nét vẽ thêm lúc đó không có trong file gửi đi và bị bỏ mà không báo |
| ADC không có nút phóng to riêng | Xem ADC lớn bằng bố cục MPR hoặc 1 ô |
| Nginx kiểm tra đăng nhập trước khi nhận file upload | API chỉ kiểm tra sau khi nhận xong cả file; người lạ có thể làm đầy ổ đĩa |
| Không dùng `Caddy` hay mở cổng trên VM | Funnel dùng được cho cả laptop và VM, nên chỉ cần một cấu hình |

## 4. Giới hạn đã biết

- **Máy chủ thật sự từ chối phiên thì vẫn bị đăng xuất và mất nét vẽ** ([#15](https://github.com/UwUswain/PBL6/issues/15)). Xảy ra khi: quá 7 ngày, tài khoản bị khóa, hoặc câu trả lời gia hạn phiên bị mất trên đường (lần gọi sau bị coi là dùng lại token cũ). Mất mạng, máy chủ lỗi hay không trả lời thì nét vẽ còn.
- Nếu lần lưu đầu chậm quá 60 giây và tới máy chủ **sau** khi web đã kiểm tra, vẫn có thể có hai bản giống nhau; không mất gì. Chặn hẳn cần mã riêng cho mỗi lần lưu, tức là sửa API.
- Sửa ghi chú rồi mới bấm Lưu lại thì thành phiên bản khác, bản trước vẫn còn.
- Kiểm tra bản trùng chỉ chạy khi bấm Lưu lại. Nếu bấm Hủy sau một lần lưu không rõ kết quả, bản đã lưu (nếu có) vẫn nằm trong danh sách phiên bản.
- Trình duyệt bị tắt đột ngột, máy mất điện: không có gì bảo vệ, vì nét vẽ chưa lưu chỉ nằm trong bộ nhớ.
- Câu hỏi chỉ tính thay đổi trên vùng khoanh; ghi chú đã gõ mà chưa vẽ gì thì không được hỏi.
- Lăn bằng touchpad gửi nhiều tín hiệu liền nhau nên có thể chuyển nhiều lát; chưa thử trên touchpad thật.
- Đang toàn màn hình mà hiện câu hỏi thì Edge tự thoát toàn màn hình; nét vẽ vẫn còn.
- Atlas: **giữ nguyên thuật toán**. Đã kiểm tra trái/phải nhất quán trên 250 ca ISLES; **độ chính xác định vị vùng não chưa được xác minh**.
- Cấu hình workspace không đi theo tài khoản sang máy khác.

## 5. Thử tay trước khi gộp

1. Mở một ca có kết quả: thấy DWI | ADC, panel Kết quả bên phải, không phải cuộn trang.
2. Bấm M hai lần rồi lăn chuột ở mỗi khung: chuyển lát, không zoom, khung kia đi theo. Tắt "Zoom chung": chỉ khung có viền phóng to, tâm ngắm vẫn chung. Chuột phải đổi W/L: khung kia đứng yên.
3. Đổi Reading → Focus → Processing: tâm ngắm và lát không đổi.
4. Kéo mép hai panel, Lưu thành Custom, đổi sang Focus rồi về Custom, tải lại trang.
5. Sửa vùng khoanh, vẽ vài nét, đổi Workspace và kéo panel: nét vẽ còn nguyên. Lưu thành phiên bản mới.
6. Đang xem bản cũ thì chạy AI: bản đang xem không đổi, có thông báo kết quả mới.
7. So sánh hai phiên bản, mở tab Atlas, duyệt, xuất PDF.
8. Đang có nét chưa lưu: bấm ⛶ rồi Esc, nét còn nguyên. Sau đó bấm Back, rồi Alt+Left: mỗi lần hỏi đúng một câu; chọn ở lại thì nét còn nguyên.
9. Tạo ca mới từ đầu: tải DWI, ADC, FLAIR, chạy AI.
10. Thử trên màn hình 1366×768.
11. Bấm `Shift + /` (ra `?`) để mở; bấm lần nữa để đóng. `/` một mình không làm gì. Thử ngay sau khi bấm: vùng ảnh, nút `?`, tab Phiên bản, một dòng phiên bản, nút Kết quả trên đầu trang. Gõ `?` trong ô ghi chú thì chỉ ra chữ.
12. Vẽ một nét trên ca `ZZTEST`, mở F12 → Network → chọn Offline, bấm Lưu: có thông báo, nét còn nguyên. Chọn lại No throttling, bấm Lưu: chỉ có thêm một phiên bản.

## 6. Mốc ổn định và cách quay lại

| Tag | Commit | Là gì |
|---|---|---|
| `web-stable-2026-12-15` | `8bace63` | Bản web trước Workspace |
| `web-workspace-2026-12-16` | `a5041d2` | Workspace đã gộp, smoke test đạt |
| `web-workspace-complete-2026-12-16` | `dae9335` | **Mốc ổn định hiện tại:** thêm cọ vẽ, #16, #18 và Floating; 235/235 kiểm tra sau khi gộp |

Các merge commit ở giữa: #16 `7a43ef5`, cọ vẽ `612dcc6`, #18 `a0da36a`.

Quay lại mà không sửa lịch sử Git, trên một nhánh mới tách từ `web-demo` rồi mở PR:

```bash
git revert -m 1 <merge commit của PR cần bỏ>   # bỏ cả PR #7: a5041d2
```

Sau khi gộp PR đó, build lại trong `webapp/`: `docker compose up -d --build api web worker`, rồi `docker compose restart web`. Thiếu lệnh sau có thể gặp lỗi 502, vì nginx còn nhớ địa chỉ cũ của container API. Không cần đụng DB hay volume: các PR này không đổi schema. Nếu bỏ PR #7 thì bỏ các PR gộp sau nó trước.
