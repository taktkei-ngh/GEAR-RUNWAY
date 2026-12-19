-- ============================================================
--  ĐỀ XUẤT (chưa nằm trong migrations/ nên Supabase CLI KHÔNG áp dụng) – sửa phát hiện F-DB-3 của audit Phase 0.2
--  Vấn đề: handle_new_user() chép nguyên display_name / avatar_url từ metadata do CHÍNH người đăng ký tự khai vào hồ sơ công khai
--          (hiện qua reviews_public): avatar_url nhận bất kỳ scheme/host/độ dài (đã chứng minh lưu 100.033 ký tự và "javascript:…");
--          display_name tuỳ ý (mạo danh), có thể chứa ký tự điều khiển.
--  Sửa: chỉ nhận avatar https của Google OAuth (lh*.googleusercontent.com) dài ≤ 500; làm sạch tên (bỏ ký tự điều khiển, ký tự bidi/zero-width, chuẩn hoá khoảng trắng, ≤ 60 ký tự); ghim search_path = public, pg_temp.
--  KHÔNG sửa dữ liệu hiện có (hồ sơ đã tạo giữ nguyên). Chỉ tác động tới tài khoản đăng ký MỚI.
--  Muốn dùng: xem proposed/README.md (đưa vào migrations/ + rollbacks/ sau khi bạn duyệt, và cập nhật schema.sql).
-- ============================================================
--  v2 (Phase 1): thêm bước loại ký tự định dạng Unicode (RLO/LRO… U+202A–202E, U+2066–2069, zero-width U+200B–200F, U+2060, BOM U+FEFF, soft hyphen, C1 U+0080–009F,
--         U+2028/2029) và đổi mọi loại khoảng trắng (NBSP, U+2000–200A, U+3000…) thành 1 dấu cách; tên chỉ gồm ký tự "vô hình" => NULL (không để tên trông như rỗng).
--  QUYẾT ĐỊNH CẦN CHỦ DỰ ÁN XÁC NHẬN trước khi triển khai (xem docs/backend/PHASE-1-PROFILE-HARDENING-REVIEW.md): danh sách host avatar được phép; có chặn tên giả mạo thương hiệu hay không.
-- ============================================================
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_name   text;
  v_avatar text;
begin
  v_name := coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '');
  -- 1) mọi loại khoảng trắng/xuống dòng (kể cả NBSP, U+0085, U+2028/2029, khoảng trắng Unicode) => dấu cách
  v_name := regexp_replace(v_name, $re$[[:space:]\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+$re$, ' ', 'g');
  -- 2) bỏ ký tự điều khiển + ký tự định dạng Unicode dễ dùng để giả mạo/đảo chiều chữ (RLO/LRO, zero-width, BOM, soft hyphen…)
  v_name := regexp_replace(v_name, $re$[[:cntrl:]\u0080-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]$re$, '', 'g');
  -- 3) gộp dấu cách, cắt 60 ký tự, NULL nếu rỗng (tên chỉ gồm ký tự vô hình không được trông như rỗng)
  v_name := nullif(btrim(left(btrim(regexp_replace(v_name, ' +', ' ', 'g')), 60)), '');
  v_avatar := new.raw_user_meta_data->>'avatar_url';
  if v_avatar is null
     or char_length(v_avatar) > 500
     or v_avatar !~ $re$^https://lh[0-9]+\.googleusercontent\.com/[A-Za-z0-9._~:/?#@!$&()*+,;=%-]+$$re$ then
    v_avatar := null;
  end if;
  insert into public.profiles (id, display_name, avatar_url, verified)
  values (new.id, v_name, v_avatar, new.email_confirmed_at is not null)
  on conflict (id) do nothing;
  return new;
end $fn$;
