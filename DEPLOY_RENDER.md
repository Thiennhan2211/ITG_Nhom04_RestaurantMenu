# Deploy lên Render

Repository dùng `render.yaml` để build hai giao diện React và chạy API Express trên cùng một Render Web Service.

1. Đẩy repository lên GitHub hoặc GitLab rồi tạo service bằng **New → Blueprint** trên Render.
2. Cấu hình `MONGODB_URI` trỏ đến MongoDB của nhà hàng. Render tự tạo `JWT_SECRET` theo Blueprint.
3. Trong Environment Variables của service, cấu hình `CLOUDINARY_URL` từ Cloudinary Console, hoặc cấu hình đủ `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` và `CLOUDINARY_API_SECRET`. `CLOUDINARY_URL` có dạng `cloudinary://<API_KEY>:<API_SECRET>@<CLOUD_NAME>`. Khi có URL này, server ưu tiên nó để Cloud name và thông tin xác thực khớp cùng một tài khoản. Cloud name là tên tài khoản trong Cloudinary Console, không phải API Key. Không đưa API Secret hoặc `CLOUDINARY_URL` vào mã giao diện hoặc Git.
4. Để `CLOUDINARY_UPLOAD_FOLDER` là `QR-menu/products` như thư mục Dynamic folders đã tạo.
5. Deploy service `van-lang-restaurant-menu`.
6. Để bật thanh toán MoMo tại quầy lễ tân, đăng ký hồ sơ cửa hàng trên [MoMo for Business](https://business.momo.vn/) và tải mã QR tĩnh được cấp cho cửa hàng. Đặt file thành `client-admin/public/momo-qr.png`, sau đó trong **Render → service → Environment** đặt `MOMO_STATIC_QR_URL` là `/admin/momo-qr.png`. CRA sẽ phục vụ file này ở URL đó khi deploy. Nếu lưu ảnh trên nơi lưu trữ công khai khác, đặt biến này thành URL HTTPS của chính file ảnh. Có thể đặt thêm `MOMO_MERCHANT_NAME` để hiện tên cửa hàng cạnh QR.

URL gốc mở thực đơn khách; trang đăng nhập quản trị là `/admin/login`, trang lễ tân là `/admin/reception`. Mỗi mã QR lễ tân tạo link `/admin/login?table=01` đến `table=12` dựa trên host hiện tại, vì vậy QR tạo sau khi deploy sẽ dùng đúng URL Render.

Khi thêm món, form chỉ nhận JPG, PNG hoặc WebP tối đa 8 MB. Server ký yêu cầu upload cho tài khoản admin; trình duyệt tải ảnh trực tiếp vào `asset_folder` `QR-menu/products` trên Cloudinary. API Secret chỉ nằm trên Render, còn MongoDB lưu secure URL của ảnh để hình vẫn tồn tại sau khi service khởi động lại.

`MOMO_STATIC_QR_URL` là URL trỏ tới **ảnh mã QR**, không phải URL thanh toán hay API của MoMo. MoMo cấp mã sau khi tạo hồ sơ cửa hàng trên MoMo for Business; [tài liệu MoMo](https://developers.momo.vn/v3/vi/docs/payment/guides/static-qrcode/) mô tả QR tĩnh dành riêng cho doanh nghiệp. QR tĩnh không tự điền số tiền và không gửi trạng thái giao dịch về phần mềm. Khách nhập số tiền trên màn hình; lễ tân kiểm tra giao dịch trong MoMo Business rồi mới xác nhận thanh toán. Tự động đối soát cần QR động và tích hợp API MoMo.

Nếu dùng MongoDB Atlas, cho phép kết nối từ Render trong mục Network Access.
