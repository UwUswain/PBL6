Mục tiêu phục vụ cả bác sĩ (chuyên môn sâu) và bệnh nhân (trực quan, dễ hiểu) trên cùng một giao diện đòi hỏi cấu trúc phân tầng thông tin rõ ràng. Giao diện y khoa cần loại bỏ hoàn toàn các yếu tố đồ họa rườm rà, tập trung vào không gian hiển thị ảnh và dữ liệu định lượng.

  

Dưới đây là cấu trúc UI/UX chia làm 3 khu vực (3-Panel Layout) giải quyết trực tiếp mục tiêu của đồ án:

  

**1. Bảng điều khiển & Đầu vào (Cột Trái - Tương tác dữ liệu)**

  

- **Khu vực Upload:** 3 ô tải file độc lập cho DWI, ADC, FLAIR (có cảnh báo nếu sai định dạng `.nii.gz`).
    
      
    
- **Công cụ trực quan:** Thanh trượt (Slider) chỉnh độ trong suốt (Opacity) của mask đỏ. Nút Toggle (Bật/Tắt) mask nhanh để bác sĩ so sánh đối chiếu giữa ảnh gốc và vùng AI khoanh.
    
      
    
- **Action Button:** Nút "Xuất Mask NIfTI" cho phép bác sĩ tải file `predicted_mask.nii.gz` về máy để tích hợp vào hệ thống PACS nội bộ của bệnh viện hoặc tự chỉnh sửa thêm.
    
      
    

**2. Không gian chẩn đoán (Trung tâm - Dành cho Bác sĩ)**

  

- **Lưới đa góc nhìn (Multiplanar View):** Sử dụng hàm `nv.setSliceType(nv.sliceTypeMultiplanar)` của Niivue để chia vùng canvas làm 4 ô: 3 mặt cắt giải phẫu (Axial - ngang, Sagittal - dọc, Coronal - trán) và 1 khung 3D Render tổng thể.
    
      
    
- **Đồng bộ tọa độ không gian:** Khi bác sĩ cuộn chuột hoặc click vào một điểm nghi ngờ trên mặt cắt Axial, hệ thống tự động di chuyển dấu thập (crosshair) ở 2 mặt cắt còn lại về đúng tọa độ không gian đó để xác nhận ranh giới tổn thương.
    
      
    

**3. Báo cáo định lượng (Cột Phải - Trọng tâm cho Bệnh nhân)**

  

- **Chỉ số đo lường sinh học:** Hiển thị tự động **Thể tích khối nhồi máu (ml)** (tính bằng số lượng voxel mask $\times$ thể tích vật lý của 1 voxel). Một con số tuyệt đối giúp bệnh nhân và người nhà dễ dàng hình dung mức độ nghiêm trọng thay vì nhìn các mặt cắt xám xịt.
    
      
    
- **Khối 3D trực quan:** Ô Render 3D được thiết lập chế độ não trong suốt (Glass Brain) với ổ tổn thương phát sáng màu đỏ. Đây là hình ảnh "dịch" ngôn ngữ y khoa sang ngôn ngữ hình ảnh phổ thông cho bệnh nhân.
    
      
    
- **Nút "Xuất Báo cáo PDF":** Tự động chụp lại khung hình hiện tại của Niivue kèm theo các chỉ số thể tích để xuất thành một file báo cáo đơn giản.
    
      
    

Bạn muốn bắt đầu bằng việc phác thảo cấu trúc giao diện HTML/TailwindCSS chia 3 cột này, hay muốn cấu hình lại đoạn script Niivue hiện tại để bật chế độ chia 4 màn hình (Multiplanar) trước?