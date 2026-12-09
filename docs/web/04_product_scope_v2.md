# Phạm vi sản phẩm v2: từ demo thành web dùng được ngay

Cập nhật: 09/12/2026. Trạng thái: **kế hoạch hiện hành**; nhóm chưa chọn phần nào làm, phần nào chỉ nêu là hướng phát triển (mục 8). Lịch làm do nhóm tự sắp xếp. Phần rủi ro nhóm sẽ bổ sung sau.

**Khi các tài liệu nói khác nhau**, theo thứ tự: dòng mới nhất trong [nhật ký quyết định](03_web_decisions_log.md) → file này → [kế hoạch giai đoạn 7](01_phase7_accounts_management_plan.md) → các file còn lại (chỉ còn giá trị lịch sử).

## 1. Mục tiêu

Trước đây: một bản demo để bảo vệ, chạy được luồng tải ảnh → chạy model → duyệt kết quả → bệnh nhân xem.

Mục tiêu mới: một hệ thống **hỗ trợ bác sĩ đọc ảnh nhồi máu não**, có đủ nghiệp vụ để một khoa thần kinh vận hành được ngay về mặt phần mềm.

**"Dùng ngay" không có nghĩa là dùng để chẩn đoán thật.** Trước khi dùng cho bệnh nhân thật còn thiếu: kiểm định model trên ảnh ngoài ISLES, bước tách sọ cho ảnh bệnh viện (model chỉ học ảnh đã tách sọ), người có chuyên môn y khoa duyệt câu chữ, và giấy phép atlas FSL (hiện chỉ cho dùng phi thương mại).

Gồm ba nghiệp vụ:

- **Bác sĩ:** quản lý hồ sơ bệnh nhân, đọc ảnh MRI với AI hỗ trợ, ra kết luận và theo dõi bệnh nhân.
- **Admin:** quản lý người dùng và tổ chức, thống kê, và **quản lý vòng đời model AI** (model phải qua đánh giá mới được dùng).
- **Bệnh nhân:** xem hồ sơ bệnh lý của mình, liên lạc với bác sĩ, đặt lịch tái khám.

Nguyên tắc xuyên suốt:

- **AI chỉ hỗ trợ.** Mọi kết quả AI phải được bác sĩ duyệt mới đến tay bệnh nhân. Mọi màn hình hiện kết quả AI đều ghi rõ "Kết quả do AI đề xuất, chưa phải chẩn đoán" cho tới khi bác sĩ ký duyệt.
- **Truy vết được.** Mọi lần xem, sửa, duyệt dữ liệu bệnh nhân đều ghi nhật ký: ai, lúc nào, làm gì, từ đâu. Nhật ký chỉ ghi tên trường đã sửa, không ghi giá trị. (Hiện mới ghi các lần sửa và lần bệnh nhân xem kết quả; **chưa ghi lần bác sĩ mở xem hồ sơ**.)
- **Không xóa cứng dữ liệu y tế.** Chỉ xóa mềm, kèm lý do; khôi phục được. Hết thời hạn lưu thì hệ thống chỉ báo, không tự xóa.
- **Một người chỉ thấy đúng phần mình cần.** Bác sĩ chỉ thấy bệnh nhân mình phụ trách hoặc được mời hội chẩn; trưởng khoa thấy thêm bệnh nhân trong khoa mình; bệnh nhân chỉ thấy hồ sơ của mình; **admin không xem dữ liệu lâm sàng**.

---

## 2. Bác sĩ

### 2.1 Quản lý bệnh nhân

**Đã có (08/12):** họ tên, ngày sinh, giới tính, SĐT, email, địa chỉ, người liên hệ khẩn cấp; thêm, sửa, xóa mềm có lý do, khôi phục; tìm theo mã, họ tên, SĐT. **CCCD và BHYT để sau.** Bảng dưới là bản đầy đủ.

| Chức năng | Chi tiết |
|---|---|
| **Hồ sơ hành chính** | Họ tên, ngày sinh, giới tính, số điện thoại, email, địa chỉ, số CCCD, số BHYT và hạn dùng, nghề nghiệp, người liên hệ khẩn cấp (tên, quan hệ, số điện thoại) |
| **Thêm, sửa, xóa mềm, khôi phục** | Xóa phải nhập lý do. Không xóa được khi còn ca đang chạy hoặc lịch hẹn chưa diễn ra. Nhật ký chỉ ghi tên trường đã sửa |
| **Chống trùng hồ sơ** | Khi tạo mới, cảnh báo nếu trùng CCCD, BHYT, hoặc cùng họ tên và ngày sinh. Nếu hồ sơ trùng thuộc bác sĩ khác thì chỉ báo "đã tồn tại", không hiện thông tin. Trưởng khoa gộp hồ sơ trùng (admin không xem dữ liệu bệnh nhân) |
| **Tiền sử và yếu tố nguy cơ đột quỵ** | Tăng huyết áp, đái tháo đường, rung nhĩ, rối loạn mỡ máu, bệnh tim, hút thuốc, rượu bia, đột quỵ hoặc TIA cũ, tiền sử gia đình |
| **Thuốc đang dùng và dị ứng** | Đặc biệt là thuốc chống đông và chống kết tập tiểu cầu. Dị ứng hiện thành dải cảnh báo đỏ ở đầu hồ sơ |
| **Tìm kiếm và lọc** | Theo mã, họ tên, số điện thoại, CCCD; lọc theo trạng thái ca, yếu tố nguy cơ, ngày chụp |
| **Dòng thời gian bệnh nhân** | Các lần chụp, kết quả, kết luận, ghi chú, lịch hẹn, tin nhắn và thay đổi hồ sơ trên một trục thời gian |
| **Nhập từ file CSV** | Kiểm tra từng dòng, báo lỗi cụ thể trước khi lưu |

### 2.2 Thông tin lâm sàng của từng ca chụp

| Mục | Vì sao cần |
|---|---|
| **Thời điểm khởi phát** (hoặc lần cuối còn bình thường) | Mốc then chốt để quyết định điều trị tái thông mạch |
| **Điểm NIHSS** lúc vào viện | Mức độ nặng; so với thể tích tổn thương |
| Huyết áp, đường huyết lúc vào viện | |
| Triệu chứng và lý do chụp | |
| Thông số chụp: máy, từ trường, ngày giờ chụp | Giải thích chất lượng ảnh và độ tin cậy của AI |
| **Mức độ ưu tiên** (khẩn, thường) | Ca khẩn được đẩy lên đầu worklist |

### 2.3 Danh sách việc cần làm (worklist)

Hiện bác sĩ chỉ có hai trang "Bệnh nhân" và "Chờ duyệt". Đề xuất trang chủ **"Việc của tôi"**, chia theo từng bước xử lý một ca:

| Nhóm việc | Khi nào một ca rơi vào nhóm này |
|---|---|
| **Cần tải ảnh** | Ca mới tạo, còn thiếu DWI hoặc ADC |
| **Đang phân tích** | Job AI đang chờ hoặc đang chạy |
| **Chờ đọc và duyệt** | AI đã chạy xong, bác sĩ chưa duyệt |
| **Chờ hội chẩn** | Bác sĩ được đồng nghiệp mời cho ý kiến |
| **Lỗi cần xử lý** | Job lỗi, ảnh sai định dạng hoặc lệch lưới |
| **Tin nhắn chưa trả lời** | Bệnh nhân gửi câu hỏi |
| **Yêu cầu đặt lịch** | Bệnh nhân xin lịch hẹn, chờ xác nhận |
| **Lịch hẹn sắp tới** | Tái khám trong 7 ngày tới |

- Mỗi nhóm có số đếm, mở ra thành danh sách có sắp xếp và lọc.
- **Ca khẩn** (đánh dấu khẩn, khởi phát dưới 24 giờ, hoặc tổn thương lớn) đứng đầu và gắn nhãn đỏ.
- Hiện **thời gian chờ** của mỗi ca kể từ lúc AI chạy xong, đổi màu khi quá ngưỡng.

Quy trình đầy đủ của bác sĩ: **tiếp nhận → nhập thông tin lâm sàng → tải ảnh → AI phân tích → đọc ảnh, chỉnh mask → viết báo cáo → ký duyệt → hẹn tái khám → trả lời bệnh nhân.**

### 2.4 Đọc ảnh và nhận diện nhồi máu não (chức năng chính)

**Trang ca bệnh React đã có:** 4 khung (coronal, sagittal, axial, 3D), phóng to một khung, chọn ảnh nền, độ mờ mask, quy ước radiological, phím tắt, nhảy tới lát có tổn thương, vẽ hoặc tẩy mask, tọa độ và giá trị voxel tại con trỏ, danh sách phiên bản mask kèm 3 vùng não chính, tải mask.

**Đã bổ sung 09/12 để đủ như web cũ:** dòng cảnh báo AI luôn hiện, bảng vùng não đầy đủ (mL, %, độ khớp atlas), so sánh hai kết quả của cùng một ca (ba màu: chỉ bản này, chỉ bản kia, cả hai; kèm Dice giữa hai bản), thời gian chạy từng job, xuất PDF qua hộp thoại in. Viewer mở ngay tại ổ lớn nhất.

**Còn lại từ web cũ, làm cùng phần đánh giá model (mục 3.2):**

| Chức năng | Ghi chú |
|---|---|
| Hộp "Về mô hình" (chỉ số, giới hạn) | Gộp với ghi chú rủi ro của model |
| Ca mẫu có nhãn chuẩn: hiện nhãn chuẩn và Dice so với nhãn | Dùng chung màn hình đánh giá model |

**Làm mới**

| Nhóm | Chức năng |
|---|---|
| Xem ảnh | Xem DWI, ADC, FLAIR cạnh nhau, đồng bộ lát cắt và con trỏ |
| | Chỉnh độ sáng và tương phản (window/level), có các mức đặt sẵn cho từng chuỗi xung |
| | Thước đo khoảng cách, đo diện tích và thể tích một vùng tự khoanh |
| | Phím tắt cho các thao tác mới; chế độ toàn màn hình |
| Tổn thương | **Danh sách từng ổ:** thể tích, bán cầu, vùng não, đường kính lớn nhất; bấm vào thì nhảy tới ổ đó |
| | Ngưỡng xác suất điều chỉnh được để xem AI chắc chắn tới đâu; bản đồ xác suất (heatmap) thay cho mask nhị phân |
| | Đánh dấu một ổ là "không phải nhồi máu" (ví dụ nhiễu, tổn thương cũ), có lý do |
| Chỉnh mask | Công cụ tô theo vùng (đổ màu theo ngưỡng cường độ), nội suy giữa các lát cắt |
| Theo dõi | **So sánh hai lần chụp của cùng bệnh nhân:** thể tích thay đổi bao nhiêu, ổ mới, ổ đã thoái lui |
| Báo cáo | **Báo cáo chẩn đoán có cấu trúc:** mô tả hình ảnh, kết luận, đề nghị. Có mẫu soạn sẵn; số liệu (thể tích, vùng não) tự điền |
| | Ảnh lát cắt chính tự chụp và chèn vào báo cáo |
| | **Ký duyệt báo cáo:** thay cho nút "Duyệt" hiện tại, không phải bước thứ hai. Sau khi ký thì khóa, muốn sửa phải tạo bản đính chính có lý do. Cho tới khi có báo cáo, nút Duyệt / Hủy duyệt vẫn dùng như hiện nay |
| | Xuất PDF có tiêu đề cơ sở, thông tin bệnh nhân, chữ ký bác sĩ, mã QR để tra cứu |
| Phản hồi cho AI | Khi duyệt, bác sĩ chấm kết quả AI: dùng được ngay, sửa ít, sửa nhiều, sai. Số liệu này dùng cho thống kê của admin |
| Định dạng | Nhận file DICOM tải lên (thư mục hoặc zip), tự chuyển sang NIfTI, tự nhận dạng chuỗi xung và **tách sọ**. Kết nối thẳng với PACS là hướng phát triển |

### 2.5 Làm việc nhóm

| Chức năng | Chi tiết |
|---|---|
| **Hội chẩn** | Mời đồng nghiệp xem một ca, bình luận theo từng ca và gắn bình luận vào vị trí trên ảnh |
| **Chuyển bệnh nhân** | Chuyển cho bác sĩ khác phụ trách, có lý do; ghi nhật ký |
| **Duyệt hai cấp** | Tùy chọn: bác sĩ nội trú duyệt, bác sĩ cấp trên ký xác nhận. Khi bật, bệnh nhân chỉ thấy kết quả sau chữ ký cuối cùng |
| **Cảnh báo kết quả nguy cấp** | Tổn thương lớn hoặc nhiều ổ thì báo ngay cho bác sĩ phụ trách và ghi lại lúc đã xem |

### 2.6 Lịch làm việc của bác sĩ

- Mở khung giờ khám trống theo tuần.
- Xác nhận, đổi hoặc hủy lịch hẹn của bệnh nhân.
- Xem lịch theo ngày hoặc tuần.

---

## 3. Admin

### 3.1 Bảng thống kê (trang chủ của admin)

| Nhóm | Chỉ số |
|---|---|
| Khối lượng | Số bệnh nhân, ca chụp, ca đã duyệt; theo ngày, tuần, tháng; theo khoa và theo bác sĩ |
| Tồn đọng | Số ca chưa duyệt, ca quá thời gian chờ, tin nhắn chưa trả lời |
| Thời gian xử lý | Từ lúc tải ảnh đến lúc AI xong; từ lúc AI xong đến lúc bác sĩ duyệt |
| Chất lượng AI | **Tỷ lệ bác sĩ sửa mask AI** và mức sửa (Dice giữa bản AI và bản đã duyệt) theo từng model; điểm bác sĩ chấm |
| Lâm sàng | Phân bố thể tích tổn thương, các vùng não hay gặp, phân bố yếu tố nguy cơ |
| Bệnh nhân | Số tài khoản bệnh nhân đang dùng, lịch hẹn, tỷ lệ đến khám |

- Lọc theo khoảng thời gian; xuất CSV.
- Số liệu thống kê không hiện thông tin định danh bệnh nhân.

### 3.2 Quản lý model AI: kiểm duyệt trước khi đưa vào dùng

Hiện tại model nào có trong `web/config.yaml` và có checkpoint là bác sĩ dùng được ngay. Đề xuất cho mỗi model một **vòng đời**:

```
Nháp ──► Đang đánh giá ──► Đạt / Không đạt ──► Chạy thử ẩn ──► Đang dùng ──► Ngừng dùng
         (chạy tự động)    (admin xem báo cáo)  (song song,     (bác sĩ thấy)  (giữ lịch sử)
                                                 bác sĩ không thấy)
```

**Đã làm 10/12 (bước "Đang đánh giá"):** trang **Đánh giá model** của admin. Worker chấm từng ca một, nhường cho ca của bác sĩ, khởi động lại thì chạy tiếp. Có Dice (TB, trung vị, SD), HD95, lệch thể tích, F1 theo ổ, tỷ lệ bỏ sót theo kích thước ổ, báo nhầm ở ca không tổn thương, giây/ca, 5 ca thấp nhất, ô thử ngưỡng (chưa lưu). Bộ ca khai báo ở `evaluation_sets` trong `web/config.yaml`.

Bộ hiện có: 50 ca kiểm định fold 0 của ISLES-2022. Chỉ dùng checkpoint **chưa train** trên các ca này, nên ensemble 5 fold được chấm bằng checkpoint fold 0 (điểm trùng model đơn cùng loại).

| Model (10/12, 50 ca) | Dice TB | Trung vị | HD95 (mm) | Lệch thể tích (mL) | F1 theo ổ | Giây/ca |
|---|---|---|---|---|---|---|
| SwinUNETR, 3 kênh | 0,623 | 0,723 | 39,6 | 4,45 | 0,363 | 2,9 |
| SegResNet, 3 kênh (mặc định) | 0,607 | 0,724 | 33,8 | 6,29 | 0,421 | 1,1 |
| SegResNet, DWI+ADC | 0,602 | 0,725 | 30,8 | 7,80 | 0,435 | 0,7 |
| SwinUNETR, DWI+ADC | 0,602 | 0,694 | 38,8 | 5,07 | 0,362 | 2,5 |
| MedNeXt, 3 kênh | 0,564 | 0,684 | 35,2 | 8,45 | 0,404 | 6,5 |
| SwinUNETR, DWI+ADC+eDWI | 0,561 | 0,641 | 58,8 | 6,09 | 0,277 | 3,7 |

Cao hơn số trong `train.log` (0,03 đến 0,09) vì web suy luận khác lúc train: patch chồng 0,5 thay vì 0,25, cắt nền trước, chấm trên lưới ảnh gốc. Chạy lại đúng cách cũ thì ra đúng số cũ (SegResNet 0,533; MedNeXt 0,473).

**Chưa làm:** lưu ngưỡng và trạng thái Đạt/Không đạt, đặt model mặc định trên web, chạy thử ẩn, ghi chú rủi ro, biểu đồ, mã băm checkpoint.

**1. Thêm model.** Admin khai báo:

- Tên, phiên bản, kiến trúc, modality đầu vào.
- Đường dẫn checkpoint, đặt sẵn trong `experiments/runs` trên máy chủ (không tải lên qua web).
- Dữ liệu dùng để train và các ca đã dùng để train.

Hệ thống tự kiểm tra checkpoint đọc được và tính mã băm để đảm bảo file không bị thay sau khi duyệt.

**2. Đánh giá tự động.**

- Worker chạy model trên **bộ kiểm thử cố định**, lấy từ **dataset khác nhưng gần giống ISLES-2022** (chốt 08/12). Lý do: mọi ca ISLES-2022 đều đã nằm trong tập train của ít nhất một fold.
- Dataset chọn phải có DWI **và ADC** (mọi model hiện có đều cần ADC), có nhãn nhồi máu cấp, đã tách sọ hoặc tách được. Model cần FLAIR chỉ chấm được trên ca có FLAIR.
- Dùng lại pipeline dự đoán và tính Dice của web cũ (`/api/predict`, phần so với ground truth) và hàm thống kê trong `src/`.

**3. Báo cáo đánh giá** theo tiêu chí cố định:

| Nhóm | Tiêu chí |
|---|---|
| Độ chính xác | Dice trung bình và trung vị, HD95 (mm) |
| Thể tích | Sai số thể tích tuyệt đối (mL), biểu đồ Bland–Altman |
| Phát hiện ổ | F1 theo ổ, **tỷ lệ bỏ sót ổ** chia theo kích thước ổ |
| An toàn | Dương tính giả trên ca không có tổn thương |
| Theo nhóm | Kết quả chia theo thể tích tổn thương, bán cầu, có hoặc không có FLAIR |
| Hiệu năng | Thời gian chạy, VRAM, tỷ lệ lỗi |
| Độ ổn định | Độ lệch chuẩn giữa các ca; 5 ca tệ nhất kèm ảnh |

**Ngưỡng "Đạt"** (chốt 09/12): **chưa đặt sẵn**. Đánh giá tất cả model trước, nhóm xem điểm rồi tự chọn ngưỡng. Ý tưởng 08/12 (lấy điểm của loại model đứng thứ 3) là một lựa chọn để tham khảo.

- Điểm phải đo lại trên **cùng một bộ kiểm thử**. Các số Dice hiện có không so trực tiếp được: khác fold, có hoặc không có hậu xử lý.
- Admin nhập ngưỡng trên giao diện; ngưỡng được khóa theo từng đợt đánh giá, để đổi ngưỡng không làm thay đổi kết quả đã duyệt.
- Hiện tại **giữ cả 8 model** ở trạng thái "Đang dùng", mặc định là `segresnet_fold0`.

Các tiêu chí khác ngoài Dice chốt sau. Hệ thống tự đánh dấu tiêu chí nào đạt, tiêu chí nào không.

**4. So sánh.** Bảng đặt model mới cạnh **model mặc định đang dùng** và các model cũ, trên cùng bộ kiểm thử. Kèm:

- Biểu đồ phân bố Dice.
- Những ca hai model khác nhau nhiều nhất, xem trực tiếp bằng viewer.

**5. Chạy thử ẩn (shadow).** Model đạt thì được chạy ngầm song song trên các ca thật trong một thời gian. Bác sĩ không thấy kết quả này. Hệ thống so với bản mask bác sĩ đã duyệt, cho biết model mới có tốt hơn trên dữ liệu thật của cơ sở không.

**6. Ghi chú rủi ro bắt buộc.** Mỗi model phải có:

- Dữ liệu train (ví dụ chỉ ISLES-2022, máy chụp nào).
- Modality bắt buộc.
- Giới hạn đã biết (ví dụ ổ dưới 0,5 mL hay bị bỏ sót).
- Có rò rỉ dữ liệu khi đánh giá hay không (ensemble 5 fold đã thấy toàn bộ ca ISLES).
- Mục đích sử dụng và những trường hợp không nên dùng.

Bác sĩ thấy ghi chú này khi chọn model và trong báo cáo.

**7. Duyệt đưa vào dùng.**

- Chỉ admin được bấm duyệt, phải ghi lý do; thao tác được ghi nhật ký.
- Đặt model mặc định; ngừng dùng model cũ.
- Các ca đã chạy giữ nguyên kết quả và ghi rõ phiên bản model đã dùng.
- Quay lại phiên bản trước chỉ bằng một nút.

**8. Theo dõi sau khi dùng.**

- Tỷ lệ bác sĩ sửa mask theo tuần.
- Phân bố thể tích dự đoán.
- Tỷ lệ lỗi.

Có cảnh báo khi các chỉ số này lệch nhiều so với lúc đánh giá (dấu hiệu dữ liệu đầu vào đã thay đổi). Trang **Giám sát** đã làm (job, worker, thời gian chạy) trở thành một tab trong khu này.

### 3.3 Người dùng và tổ chức

| Chức năng | Chi tiết |
|---|---|
| Tài khoản | Đã có; thêm khoa/phòng, chức danh, số chứng chỉ hành nghề và chữ ký (dùng cho báo cáo) |
| **Xác thực hai lớp** | Mã TOTP (Google Authenticator) cho bác sĩ và admin; bệnh nhân tùy chọn |
| Phiên đăng nhập | Xem các phiên đang hoạt động của một người, thu hồi từ xa |
| Phân quyền theo khoa | Trưởng khoa xem được bệnh nhân của cả khoa |
| Khóa tự động | Khóa tài khoản **nhân viên** không dùng quá 90 ngày. Không áp dụng cho bệnh nhân, vì họ có thể nửa năm mới tái khám |

### 3.4 Hệ thống

| Chức năng | Chi tiết |
|---|---|
| Cài đặt | Thông tin cơ sở (tên, logo cho báo cáo), chính sách mật khẩu, thời hạn lưu dữ liệu (hết hạn thì báo, không tự xóa), ngưỡng cảnh báo |
| Nội dung cho bệnh nhân | Sửa trang giới thiệu, kiến thức đột quỵ, câu trả lời thường gặp |
| **Sao lưu và khôi phục** | Sao lưu cơ sở dữ liệu và ảnh theo lịch; xem danh sách bản sao lưu; hướng dẫn khôi phục đã thử |
| Nhật ký | Đã có; thêm lọc theo người, hành động, bệnh nhân; xuất CSV cho kiểm toán |
| Sức khỏe hệ thống | Dung lượng ổ đĩa, GPU, hàng đợi, cảnh báo khi sắp đầy |

---

## 4. Bệnh nhân

**Đã có:** danh sách kết quả đã duyệt kèm giải thích đơn giản; trang "Hồ sơ của tôi" (xem thông tin, tự sửa thông tin liên lạc).

Nguyên tắc nội dung (giữ từ kế hoạch giai đoạn 7): không nói tiên lượng; không hiện phần trăm não bị ảnh hưởng; không so kích thước ổ với đồ vật.

| Chức năng | Chi tiết |
|---|---|
| **Thông tin cá nhân** | Xem hồ sơ hành chính. Tự sửa số điện thoại, email, địa chỉ, người liên hệ khẩn cấp. Các mục khác gửi yêu cầu để bác sĩ sửa |
| **Hồ sơ bệnh lý** | Dòng thời gian các lần chụp; kết luận của bác sĩ bằng lời dễ hiểu; tiền sử, thuốc đang dùng, dị ứng; lời dặn |
| **Xem ảnh đơn giản** | Một lát cắt chính có tô vùng tổn thương và hình não minh họa vùng bị ảnh hưởng (đã có `PatientBrain`) |
| **So sánh các lần chụp** | Biểu đồ thể tích tổn thương qua các lần tái khám, kèm lời giải thích. **Chỉ hiện khi bác sĩ bật cho từng bệnh nhân**, vì số tăng lên dễ gây hoảng |
| **Nhắn tin với bác sĩ** | Hỏi và đáp theo từng chủ đề, đính kèm ảnh hoặc giấy tờ. Cảnh báo cố định: *"Trường hợp khẩn cấp (yếu liệt, méo miệng, nói khó) hãy gọi 115, không nhắn tin"* |
| **Đặt lịch tái khám** | Chọn khung giờ bác sĩ đã mở; bác sĩ xác nhận hoặc đổi giờ; hủy trước 24 giờ; nhắc lịch trước 1 ngày |
| **Tải báo cáo PDF** đã ký | |
| **Thông báo** | Kết quả mới, bác sĩ trả lời, lịch hẹn xác nhận hoặc thay đổi. Trong web, và qua email |
| **Nhật ký thuốc** | Danh sách thuốc theo lời dặn; bệnh nhân đánh dấu đã uống. Bác sĩ xem được mức tuân thủ |
| **Tự theo dõi** | Ghi huyết áp, đường huyết tại nhà; bác sĩ xem biểu đồ |
| **Kiến thức đột quỵ và khu vực chờ** | Dấu hiệu BE-FAST, phòng tái phát, phục hồi chức năng. Khu vực chờ bản 2 (từ M4): xoay não 3D và bấm từng thùy, câu hỏi đúng/sai, trạng thái ca bằng lời thân thiện, nút đọc to |
| **Quyền riêng tư** | Xem **ai đã xem hồ sơ của mình** và lúc nào; quản lý đồng ý sử dụng dữ liệu (ví dụ cho nghiên cứu) |
| **Người nhà** | Bệnh nhân cấp quyền cho người nhà xem hồ sơ hoặc đặt lịch giúp, thu hồi được |
| Giao diện | Chữ to, tương phản cao, dùng tốt trên điện thoại; tiếng Việt và tiếng Anh |

---

## 5. Yêu cầu chung để đạt mức sản phẩm

| Nhóm | Yêu cầu |
|---|---|
| Bảo mật | Mọi API mới có test phân quyền. Mã hóa dữ liệu nhạy cảm (CCCD, BHYT) khi lưu. HTTPS khi triển khai thật. Giới hạn số lần thử ở mọi biểu mẫu công khai |
| Tuân thủ | Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 và Nghị định 356/2025/NĐ-CP (hiệu lực 01/01/2026, thay Nghị định 13/2023): có đồng ý của bệnh nhân, mục đích sử dụng rõ ràng, quyền xem và yêu cầu sửa dữ liệu. Cần đối chiếu văn bản gốc trước khi trích trong báo cáo |
| Trải nghiệm | Giao diện thống nhất, dùng được trên máy tính bảng và điện thoại, đạt chuẩn tiếp cận WCAG AA. Mọi thao tác quan trọng có xác nhận và hoàn tác |
| Tin cậy | Sao lưu tự động; job lỗi tự báo; trang lỗi thân thiện |
| Liên thông | Xuất hồ sơ theo chuẩn HL7 FHIR; nhận ảnh từ PACS qua DICOM (hướng phát triển) |
| Vận hành | Một lệnh để cài đặt (`docker compose up`); tài liệu hướng dẫn cho từng vai trò |

---

## 6. Tác động kỹ thuật

| Phần | Thay đổi |
|---|---|
| Cơ sở dữ liệu (Alembic) | Bảng mới: hồ sơ bệnh nhân mở rộng, tiền sử, thuốc, dị ứng, thông tin lâm sàng của ca, báo cáo và chữ ký, tin nhắn, khung giờ, lịch hẹn, thông báo, đánh giá model, phản hồi của bác sĩ về AI, hội chẩn, khoa/phòng. Thêm trạng thái vòng đời và mã băm vào `model_registry` |
| Worker | Loại job mới: `evaluate` (chạy bộ kiểm thử), `shadow` (chạy ngầm), `report` (tạo PDF), `dicom` (chuyển DICOM sang NIfTI) |
| Model | `web/config.yaml` vẫn khai báo checkpoint; trạng thái vòng đời nằm trong cơ sở dữ liệu, admin đổi qua giao diện |
| Viewer | Tách các chức năng của web cũ thành component React; giữ web cũ chạy song song cho tới khi bản mới đủ chức năng |
| Gửi email | Cần một dịch vụ gửi mail (SMTP); trong môi trường demo dùng hộp thư giả lập |

---

## 7. Việc còn lại của kế hoạch giai đoạn 7 (M3, M4)

Các việc này vẫn còn hiệu lực, không bị kế hoạch mới thay thế:

| Việc | Trạng thái |
|---|---|
| M3: viewer React đủ chức năng như web cũ | Xong 09/12, trừ hộp "Về mô hình" và ca mẫu có nhãn chuẩn (mục 2.4) |
| M4: trang admin theo dõi job và so sánh model | Xong 07/12 |
| M4: khu vực chờ của bệnh nhân bản 2 | Chưa làm, đã gộp vào mục 4 |
| M4: đưa NVAUTO, SEALS, Factorizer vào worker | Chưa làm; cần tải 8,5 GB. Ba model này đã train trên cả 250 ca ISLES |
| M4: CI, rà soát bảo mật, tập dượt trên máy bảo vệ | Chưa làm |
| Đưa model v4 lên web | Chờ checkpoint; máy này không có |

---

## 8. Câu hỏi nhóm cần chốt

**Đã chốt 08/12:**

- Dữ liệu bệnh nhân: làm trước các thông tin cơ bản (họ tên, ngày sinh, giới tính, SĐT, email, địa chỉ, người liên hệ khẩn cấp). CCCD, BHYT để sau. **Đã làm.**
- Bộ kiểm thử: lấy các dataset gần giống ISLES-2022 (điều kiện ở mục 3.2).

**Đã chốt 09/12:**

- Giữ và đánh giá tất cả model hiện có; nhóm xem điểm rồi mới chọn ngưỡng Đạt.
- Thông tin cá nhân bệnh nhân là **dữ liệu giả**. Ảnh MRI dùng cho chức năng xác định ổ nhồi máu là **dữ liệu thật** từ dataset công khai gần giống ISLES-2022; nhóm tự tìm.

**Còn mở:**

1. **Dataset kiểm thử** cụ thể là bộ nào (nhóm đang tìm; điều kiện ở mục 3.2).
2. **Máy dùng khi bảo vệ:** nhóm tìm hiểu sau. Quyết định cũ là laptop RTX 4060.
3. **Checkpoint v4** có lấy được không.
4. **Những chức năng nào không làm**, chỉ nêu là hướng phát triển.
