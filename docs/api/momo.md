# Thanh toán MoMo

Tích hợp MoMo Payment Gateway v2 dùng `captureWallet`. Cấu hình trên API bằng secret store hoặc biến môi trường:

| Biến | Giá trị |
| --- | --- |
| `Momo__PartnerCode`, `Momo__AccessKey`, `Momo__SecretKey` | Bộ khóa merchant theo môi trường MoMo |
| `Momo__IpnUrl` | URL HTTPS công khai trỏ tới `/api/billing/momo/ipn` |
| `Momo__RedirectUrl` | URL HTTPS để khách quay về sau khi trả tiền |
| `Momo__ServiceActorId` | UUID ổn định dành riêng cho tác nhân MoMo để ghi nhận xác nhận tự động |
| `Momo__Production` | Mặc định `false` cho sandbox. Dùng `true` với khóa production |

Áp dụng migration của Billing trước khi chạy. Từ hóa đơn đang mở, chọn **Tạo QR MoMo**. Khi chưa nhập số tiền, hệ thống dùng số còn có thể thu sau khi trừ các khoản chờ. Nếu mất kết nối khi tạo QR hoặc đã tải lại trang, chọn **Hiện QR MoMo** trên khoản đang chờ để tiếp tục với cùng mã giao dịch và số tiền. Sau khi nhận IPN hợp lệ, hệ thống cập nhật khoản thu và phát hành phiếu thu. Màn hình thu tiền tự tải lại hóa đơn sau mỗi ba giây và ẩn QR khi khoản thu đã được xác nhận.

IPN thành công phải có chữ ký SHA-256 HMAC hợp lệ và khớp mã yêu cầu, số tiền, đối tác. Khi thiếu IPN, dùng **Tra soát MoMo** để truy vấn giao dịch qua máy chủ. Giao dịch lệch tiền, sai mã, đến sau khi hủy hoặc trùng mã giao dịch được giữ tại **Thêm → Giao dịch MoMo cần tra soát** cho Manager. Khi việc tạo QR gián đoạn, tra cứu trước khi hủy khoản chờ. Giao dịch ngân hàng ngoài kênh MoMo tiếp tục dùng quy trình xác nhận chuyển khoản thủ công.
