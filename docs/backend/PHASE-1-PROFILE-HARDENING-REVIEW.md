# Phase 1 – P0.3: Đánh giá đề xuất hardening hồ sơ (`supabase/proposed/20261210000000_profile_input_hardening`)

**Trạng thái: ĐỀ XUẤT – CHƯA ĐƯỢC DUYỆT, CHƯA TRIỂN KHAI.** Tệp vẫn nằm trong `supabase/proposed/` (Supabase CLI không đọc), không được chuyển vào `migrations/`, không chạy lên Supabase. Mọi bằng chứng dưới đây là từ **PostgreSQL 16.16 thuần + stub Supabase Auth** (không phải Supabase thật).

## 1. Đề xuất làm gì
Thay thân hàm trigger `public.handle_new_user()` (chạy khi có dòng mới ở `auth.users`) để hồ sơ công khai (`profiles` → `reviews_public`) không còn chép nguyên dữ liệu do **chính người đăng ký tự khai** (`raw_user_meta_data`). Chỉ **tài khoản đăng ký MỚI** bị ảnh hưởng; hồ sơ đã có giữ nguyên.

## 2. Phát hiện khi đọc bản đề xuất cũ (v1) và cách xử lý (v2)
Mình thử cả bản baseline đang triển khai, bản v1 và bản v2 với đầu vào xấu thật:

| Đầu vào (tên/URL) | Baseline (đang chạy) | v1 (trước Phase 1) | **v2 (nay)** |
|---|---|---|---|
| tên bắt đầu bằng U+202E (đảo chiều chữ) | giữ nguyên | **giữ nguyên** | bỏ ký tự, giữ chữ |
| tên chỉ gồm zero-width (U+200B) | giữ nguyên (trông như rỗng) | **giữ nguyên** | `NULL` |
| tên chỉ gồm NBSP | giữ nguyên | **giữ nguyên** | `NULL` |
| `Admin` + U+0085 + U+2028 + `Gear` | giữ nguyên | **vẫn còn ký tự** | `Admin Gear` |
| `Nguyễn   Văn   A` | giữ nguyên | giữ nguyên | `Nguyễn Văn A` |
| tên 61 ký tự Unicode | cắt 60 | cắt 60 | cắt 60 (đếm **ký tự**, không đếm byte) |
| `avatar_url` = `javascript:…` / `http://…` / host lạ / dài 100.033 ký tự | **lưu nguyên** | `NULL` | `NULL` |
| `https://lh3.googleusercontent.com@evil.example/…` (userinfo) | lưu nguyên | `NULL` | `NULL` |
| `https://lh3.googleusercontent.com/a/…?sz=96&x=1#frag` (Google thật) | lưu | lưu | lưu |
| `raw_user_meta_data` = `NULL` | tạo hồ sơ | tạo hồ sơ | tạo hồ sơ (đăng ký **không bị chặn**) |

Kết luận: **v1 chưa đủ** (chỉ bỏ ký tự điều khiển ASCII `[[:cntrl:]]`, còn lọt RLO/zero-width/NBSP/U+2028); v2 xử lý thêm. Chặn **mạo danh thương hiệu bằng chữ thường** (vd tên "GEAR RUNWAY Admin" viết bình thường) **không** làm được an toàn trong DB nếu chưa có chính sách – xem mục 6.

## 3. Đối chiếu từng yêu cầu của bạn
| Yêu cầu | Đánh giá |
|---|---|
| Độ dài display name | Cắt ≤ 60 **ký tự** sau khi làm sạch, `btrim`, rỗng ⇒ `NULL`. Có test (61 ký tự `Ư`). |
| Ký tự điều khiển | v2: khoảng trắng/xuống dòng ⇒ dấu cách trước, rồi bỏ `[[:cntrl:]]`, C1 (U+0080–009F), soft hyphen, U+061C, U+180E, zero-width U+200B–200F, bidi U+202A–202E & U+2066–2069, U+2060, BOM U+FEFF. Gộp dấu cách. |
| Avatar URL & scheme | Chỉ `https://lh<số>.googleusercontent.com/<ký tự URL hợp lệ>` và ≤ 500 ký tự; mọi thứ khác ⇒ `NULL`. Chặn `http:`, `javascript:`, `data:`, host lạ, userinfo `…com@evil`, host giả `…com.evil.example`, cổng tường minh `:443`, host viết hoa, khoảng trắng. Bảo thủ có chủ đích. |
| Tác động tới trigger | Không đổi tên/chữ ký hàm, không đổi trigger `on_auth_user_created`; `create or replace` **giữ nguyên ACL** (đã test: `anon`/`authenticated` vẫn không EXECUTE). Ghim `search_path = public, pg_temp`. Hàm chỉ dùng toán tử trên `text` nên không có đường lỗi hợp lý nào chặn đăng ký; **ghi chú rủi ro:** nếu hàm trigger ném lỗi thì GoTrue không tạo được người dùng – vì vậy bản v2 cố ý không thêm bước nào có thể lỗi (không `normalize()`, không ép kiểu). |
| Tác động tới view `reviews_public` | Không đổi view/cột; chỉ giá trị mới của `display_name`/`avatar_url` (an toàn hơn). Hồ sơ cũ vẫn chứa dữ liệu thô (xem mục 6c). |
| Tác động tới frontend | `reviews.js` đã chỉ nhận avatar `https://` và dùng `textContent`; sau đề xuất, avatar chỉ còn Google ⇒ người dùng email-OTP luôn hiện chữ cái đầu như hiện nay. Không cần sửa frontend. |
| Rollback | `…down.sql` trả đúng thân hàm baseline, không đụng dữ liệu. **Đã chứng minh** (runner bước 11): `pg_dump` sau rollback **giống hệt** trạng thái trước khi áp dụng đề xuất. |
| Tương thích schema & migration đã triển khai | Không thêm/xoá/đổi cột, bảng, policy, quyền. Chỉ thay thân một hàm do baseline tạo. Áp dụng ×2 an toàn (idempotent). Dữ liệu hiện có không đổi (md5 trước/sau). |

## 4. Bằng chứng kiểm thử (PostgreSQL thuần – **không** phải Supabase)
- `supabase/proposed/03_profile_input_hardening.test.sql`: 19 tài khoản giả, **31 assertion** (tên: RLO, zero-width, NBSP, C1/LS, gộp dấu cách, 61 ký tự, xuống dòng/tab, chỉ có `name`; avatar: Google hợp lệ có query/fragment, `http:`, `javascript:`, host lạ, quá dài, host giả, userinfo, cổng, viết hoa, khoảng trắng; `verified`; hồ sơ sẵn có không đổi; `search_path`; ACL; metadata `NULL`).
- Đột biến: **10/10** lần làm yếu SQL (bỏ bidi, bỏ zero-width, bỏ NBSP, bỏ bước khoảng trắng, bỏ gộp dấu cách, bỏ cắt 60, nới regex avatar, bỏ giới hạn độ dài, bỏ `NULL` khi rỗng, bỏ ghim `search_path`) đều bị test bắt. Một đột biến ban đầu **lọt** (gộp dấu cách thứ hai) → đã thêm ca test `a \u200B b` rồi bắt được.
- `run-local-tests.sh` bước 11: áp dụng ×2 → test 03 + 01 + 02 đạt → rollback về đúng trạng thái trước.

## 5. NOT VERIFIED
Chạy trên Supabase thật; luồng đăng ký thật của GoTrue (kiểu dữ liệu metadata thật, đường OAuth Google, định dạng URL ảnh Google thật ngoài mẫu `lh3…/a/…`); hành vi khi tạo người dùng bằng Dashboard/Admin API; chạy trên Windows.

## 6. QUYẾT ĐỊNH CẦN CHỦ DỰ ÁN XÁC NHẬN (mình không tự quyết)
a. **Host avatar được phép.** Hiện chỉ Google (`lh*.googleusercontent.com`). Dự án có bật nhà cung cấp OAuth nào khác (Facebook, GitHub, Discord, Apple…) không? Mỗi nhà cung cấp cần thêm host cụ thể; nếu không có ảnh thì avatar để trống (hiện chữ cái đầu).
b. **Quy tắc tên hiển thị.** Có muốn chặn/gắn nhãn tên giả thương hiệu ("GEAR RUNWAY", "Admin", "Support"…) không? Cách làm (danh sách cấm trong trigger, hay gắn nhãn "Khách hàng", hay chỉ kiểm tay khi duyệt) là chính sách của bạn; DB không tự biết. Hiện: kiểm duyệt viên cần xem tên + ảnh khi duyệt review.
c. **Hồ sơ đã tạo trước đó** chứa dữ liệu thô. Có muốn làm sạch không? Truy vấn **chỉ đọc** để xem trước: `select id, left(avatar_url, 80) from public.profiles where avatar_url is not null and avatar_url !~ '^https://lh[0-9]+\.googleusercontent\.com/';` – sửa dữ liệu (đặt `NULL`) phải là thao tác tay có quyết định riêng.
d. Có cần **đồng bộ lại** khi người dùng đổi tên/ảnh ở nhà cung cấp? Hiện hồ sơ chỉ được tạo một lần lúc đăng ký (không đổi).
e. Có muốn chuẩn hoá **NFKC** (gộp chữ full-width/lookalike)? Cần `normalize()` của Postgres (chỉ chạy được khi DB là UTF-8) – thêm rủi ro lỗi trigger; mình chưa đưa vào.
f. Đường triển khai khi đồng ý: chép vào `migrations/` + `rollbacks/` + `tests/`, cập nhật `schema.sql`, `frozen-files.sha256`, chạy `run-local-tests.sh` (kiểm đồng bộ), **làm riêng** và chạy trên DEV trước. Mình **không** làm bước này trong Phase 1.
