/* Cấu hình Supabase Auth cho storefront (project DEV).
 * anonKey: dán khóa "publishable" (sb_publishable_…) hoặc "anon" lấy ở Supabase Dashboard → Project Settings → API Keys.
 * Khóa này công khai theo thiết kế; dữ liệu được bảo vệ bằng RLS.
 * TUYỆT ĐỐI KHÔNG dán khóa service_role hoặc sb_secret_… vào đây (auth.js sẽ từ chối khởi động). */
window.GEAR_AUTH = {
  url: 'https://ninrcrcncospqfenornr.supabase.co',
anonKey: 'sb_publishable_-1IhXGEdLIu8t33XWzm2mA_STK_CdOd'
};
