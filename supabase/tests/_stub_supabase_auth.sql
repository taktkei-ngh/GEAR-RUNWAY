-- ĐÃ CHUYỂN: tệp giả lập này nay nằm ở tools/local-pg/stub_supabase_auth.sql (ngoài thư mục supabase/ để CLI không tự chạy).
-- Bạn có thể XOÁ tệp này. Nội dung dưới đây vô hại: chỉ báo lỗi nếu có ai vô tình thực thi nó.
do $$ begin
  raise exception 'Tệp này đã được chuyển sang tools/local-pg/stub_supabase_auth.sql và bị vô hiệu hoá. Không chạy nó trên Supabase.';
end $$;
