# Đưa web ra Internet (0 đồng)

> **Trạng thái 15/12/2026:** cấu hình đã viết và thử trên máy. **Chưa** mở ra Internet, **chưa** tạo tài nguyên cloud.
> Làm xong mục 1 rồi mới chạy lệnh ở mục 3.

Hai nơi chạy, **cùng một cách mở ra ngoài** là Tailscale Funnel (link HTTPS cố định, không mở cổng router hay firewall):

| | A. Laptop | B. VM Azure for Students |
|---|---|---|
| AI | GPU, 10–40 giây/ca | CPU, khoảng 9 phút/ca hoặc hơn |
| Khi laptop tắt | Web ngừng | Web vẫn chạy |
| File cấu hình | `public.yml` | `public.yml` + `cpu.yml` |

Bản public là một bộ container riêng tên `pbl6-public`: DB, ảnh và mật khẩu riêng. Nó **không** thấy dữ liệu của bản đang phát triển.

```
Người xem ──HTTPS──> Tailscale ──đường nối do máy mình tự mở──> 127.0.0.1:8081 ──> nginx ──> API ──> DB, worker AI
                                  (kèm IP thật, PROXY protocol)
```

## 1. Phải xong trước khi mở

- [ ] Mật khẩu mới hoàn toàn cho DB, admin và bác sĩ. Không dùng lại mật khẩu của bản phát triển.
- [ ] Chỉ đưa lên ảnh được phép dùng. Ảnh ISLES-2022 lấy từ bản mở trên Zenodo (v2.3, https://doi.org/10.5281/zenodo.7153326), giấy phép CC BY 4.0: được hiển thị khi ghi nguồn (tác giả, link giấy phép, nêu thay đổi), xem mục "Data and image credits" trong README gốc. File `LICENSE` đi kèm bộ dữ liệu còn câu "không phân phối lại khi chưa có văn bản đồng ý": không đưa file MRI gốc lên repo, và chỉ mở ảnh cho người đã đăng nhập.
- [ ] Không chép DB hay bản sao lưu của bản phát triển sang (có ca `ZZTEST` và dữ liệu cũ).
- [ ] Chạy thử mục 4 trên máy, mọi dòng đều đúng.

## 2. Chuẩn bị (một lần)

Tất cả lệnh chạy trong thư mục `webapp/`.

1. `cp deploy/.env.public.example deploy/.env.public` rồi điền hai mật khẩu bằng `openssl rand -hex 24`. DB chỉ đọc hai mật khẩu này ở **lần chạy đầu tiên**. Điền thêm `PUBLIC_URL` (địa chỉ https Funnel in ra ở mục 3, không có `/login`) để phiếu PDF đã duyệt có mã QR dẫn tới trang đăng nhập; để trống thì phiếu không có QR. Đổi giá trị này phải build lại `web`.
2. Chép hai file model (không có trong git) vào `deploy/weights/`, rồi kiểm SHA-256 **trước khi** chạy hay restart worker:
   - `dual_segresnet_v4_fold0_weights.pth` (147 MB, V4): worker kiểm theo `weights.sha256`; thiếu hoặc sai file thì **cả worker không chạy**.
   - `dual_segresnet_v3_paired_f0_weights.pth` (147 MB, V3, model mặc định): chép từ `experiments/runs/dual_segresnet_fold0_20261111_132801/weights.pth`. App so file này với `sha256` trong `web/config.yaml` khi nạp; thiếu file thì V3 báo không có sẵn, sai file thì job V3 báo lỗi. V4 vẫn chạy trong cả hai trường hợp.

   ```bash
   cd deploy/weights
   echo "96fcd7bfba2ada228d2d7f186ab78de8e40570e853f01a4111266b5fda59bc30  dual_segresnet_v4_fold0_weights.pth" | sha256sum -c
   echo "c3ff90b091faee0e37c2c0034f63884b2d6bf1372939f0f8d2ae6dcec9b4f31d  dual_segresnet_v3_paired_f0_weights.pth" | sha256sum -c
   ```

   Cả hai dòng phải in `OK`. Nếu chạy `up` khi chưa có file V3, Docker sẽ tạo một **thư mục** trống cùng tên: xóa thư mục đó, chép đúng file rồi `up -d worker`.
3. Cài Tailscale, đăng nhập, bật HTTPS và Funnel cho máy này khi lệnh ở mục 3 hỏi.

### Riêng cách B: kiểm tra Azure trước khi tạo máy

1. Vào https://portal.azure.com, mở **Subscriptions**. Phải có dòng **Azure for Students**, trạng thái **Active**. Nếu chỉ thấy *Free Trial* hoặc *Pay-As-You-Go* thì **dừng lại**: loại đó cần thẻ.
2. Mở **Education** (gõ vào ô tìm kiếm) để xem credit còn lại và ngày hết hạn.
3. Trong subscription đó, spending limit phải đang **bật**: hết credit thì dịch vụ tự tắt, không tính tiền.
4. Tạo VM Ubuntu 24.04, cỡ `B2as_v2` (2 CPU, 8 GB), ổ 64 GB, chỉ cho SSH từ IP của mình. Không mở cổng 80/443. Giá đã tra ngày 15/12: khoảng 0,10 USD/giờ, chưa gồm ổ đĩa và IP. Vùng hoặc cỡ máy có thể bị tài khoản sinh viên từ chối; khi đó thử vùng khác.
5. Trên VM: cài Docker Engine và Tailscale, `git clone`, rồi làm bước 1–3 ở trên. Chép model bằng `scp`.
6. Tắt máy khi không dùng bằng **Stop (deallocate)** trên portal. Tắt từ trong Ubuntu vẫn bị trừ credit.

## 3. Chạy

```bash
# A. Laptop có GPU. Dừng bản phát triển trước cho đủ RAM và GPU: docker compose stop
docker compose -f docker-compose.yml -f deploy/public.yml --env-file deploy/.env.public up -d --build

# B. VM không có GPU: thêm cpu.yml
docker compose -f docker-compose.yml -f deploy/public.yml -f deploy/cpu.yml --env-file deploy/.env.public up -d --build

# Mở ra Internet. Lệnh này in ra link https://<tên máy>.<tailnet>.ts.net
tailscale funnel --bg --proxy-protocol=2 --tls-terminated-tcp=443 tcp://127.0.0.1:8081

# Đóng lại
tailscale funnel reset
```

Đăng nhập `admin`, đổi mật khẩu theo yêu cầu, rồi tạo tài khoản bác sĩ.

## 4. Kiểm tra

Trên máy, chưa cần Funnel (cần Python 3):

```bash
python deploy/check_public.py
```

| Kiểm tra | Vì sao |
|---|---|
| Cổng chỉ nghe ở `127.0.0.1` | Không ai trong mạng Wi-Fi vào thẳng được |
| Kết nối thiếu PROXY protocol bị từ chối | Chỉ tunnel được dùng cổng này |
| Header `X-Forwarded-For` giả không có tác dụng | Không lách được giới hạn đăng nhập sai |
| Một IP bị khóa, IP khác vẫn đăng nhập được | Một người phá không khóa cả hệ thống |
| Upload khi chưa đăng nhập bị chặn ngay | Không ai làm đầy ổ đĩa được |
| DB và API không mở cổng ra ngoài | |

Sau khi mở Funnel: thử lại bằng điện thoại dùng 4G, đi hết luồng đăng nhập → upload → chạy AI → sửa → duyệt → tài khoản bệnh nhân.

Container healthy chưa chứng minh AI chạy được. Log worker phải có `model dual_segresnet_v3_paired_f0 available=True` và `model dual_segresnet_v4 available=True`; sau đó chạy thật một ca bằng V3, đến khi có mask và thể tích.

## 5. Sao lưu và khôi phục

```bash
sh deploy/backup.sh                 # in ra thư mục vừa tạo; bản cũ tự xóa bằng tay khi cần
```

Khôi phục vào một bộ đang chạy (**ghi đè** dữ liệu hiện có):

```bash
dc="docker compose -f docker-compose.yml -f deploy/public.yml --env-file deploy/.env.public"
b=deploy/backups/<thư mục>
$dc stop api worker
$dc exec -T db pg_restore -U pbl6 -d pbl6 --clean --if-exists < $b/db.dump
$dc start api
$dc exec -T api tar -C /srv -xzf - < $b/data.tgz
$dc start worker
```

Chạy hằng ngày: `cron` trên VM, Task Scheduler trên laptop. Nên chép thêm một bản ra khỏi máy đó.

## 6. Dự phòng

Funnel lỗi sát giờ demo: chạy bản phát triển ở `http://127.0.0.1:8080` trên chính laptop. Không dùng Cloudflare Quick Tunnel với `public.yml`: cổng 8081 chỉ nhận PROXY protocol của Tailscale.
