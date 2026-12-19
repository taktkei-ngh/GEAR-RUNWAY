# supabase/proposed/ – đề xuất thay đổi DB CHƯA triển khai

Thư mục này **không** nằm trong `migrations/` nên `supabase db push` không bao giờ áp dụng nó. Mọi thứ ở đây đã được test trên Postgres thuần (xem `docs/backend/PHASE-0.2-AUDIT.md`) nhưng **chưa** chạy trên Supabase thật.

| Đề xuất | Sửa phát hiện | Trạng thái |
|---|---|---|
| `20261210000000_profile_input_hardening` | F-DB-3 – avatar_url/display_name do client tự khai đi thẳng vào hồ sơ công khai | **v2 (Phase 1)**: đã test (`03_…test.sql`, 30+ ca, có đột biến) + rollback đã test trên Postgres thuần; **chưa duyệt, chưa chạy trên Supabase** – cần quyết định của chủ dự án, xem `docs/backend/PHASE-1-PROFILE-HARDENING-REVIEW.md` |

## Cách đưa vào triển khai (khi bạn đồng ý)
1. Triển khai Phase 0.1 lên DEV và xác nhận trước. Đừng gộp hai việc.
2. Chép `20261210000000_profile_input_hardening.sql` vào `supabase/migrations/`, `…down.sql` vào `supabase/rollbacks/`, `03_…test.sql` vào `supabase/tests/`.
3. Cập nhật `supabase/schema.sql` (thay hàm `handle_new_user` bằng bản mới) và chạy `sh supabase/tests/run-local-tests.sh` – bước kiểm tra đồng bộ `schema.sql ≡ migrations` sẽ báo lệch nếu quên.
4. (Tuỳ chọn, thao tác tay vì đụng dữ liệu) làm sạch hồ sơ đã tạo trước đó:
   `select id, left(avatar_url, 80) from public.profiles where avatar_url is not null and avatar_url !~ '^https://lh[0-9]+\.googleusercontent\.com/';` – xem trước rồi mới quyết định `update … set avatar_url = null`.
