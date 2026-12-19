'use strict';
/* Kiểm thử assets/gear/reviews.js (Phase 1): chạy NGUYÊN VĂN tệp nguồn trong Node (vm + DOM giả). Không mạng, không Supabase, không gói ngoài.
 *   node --test tools/tests/reviews/
 * Đây là test NGUỒN/LOGIC phía trình duyệt giả lập. KHÔNG thay thế test với Supabase DEV thật hay trình duyệt thật với tài khoản member/admin thật. */
const { test, describe, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { load, flush, SRC, SRC_PATH } = require('./harness');

const PROD = 'www.example-shop.vn';
const CFG = { url: 'https://abcdefghijklmnop.supabase.co', key: 'sb-anon-test-key-not-a-secret' };
const b64u = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = (role) => `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ role, iss: 'test' })}.${b64u('sig')}`;
const REV = (i, extra) => Object.assign({ id: 'r' + i, user_id: 'u' + i, rating: 5, title: 'Tiêu đề ' + i, content: 'Nội dung thật số ' + i + ' đủ dài', created_at: '2026-12-01T00:00:00Z', display_name: 'Khách Thật ' + i, verified: true }, extra);
const session = (id) => ({ 'gear-auth-v1': JSON.stringify({ access_token: 'tok-' + id, expires_at: Math.floor(Date.now() / 1000) + 3000, user: { id } }) });
const DEMO_NAMES = ['Minh Anh', 'Quốc Bảo', 'Gia Linh'];
const noDemo = (h, label) => { assert.ok(!/DEMO/.test(h.text()), label + ': không có chữ DEMO'); DEMO_NAMES.forEach((n) => assert.ok(!h.text().includes(n), label + ': không có review giả ' + n)); assert.equal(h.storage.has('gear-demo-reviews-v3'), false, label + ': không ghi dữ liệu demo'); };
const liveHandler = (list) => (req) => (/reviews_public/.test(req.url) ? { status: 200, json: list } : { status: 200, json: [] });
afterEach(() => mock.timers.reset());

describe('P0.1 – DEMO không xuất hiện trên production', () => {
  test('1) Production, KHÔNG cấu hình Supabase: không review giả, không nút DEMO, không gọi mạng', async () => {
    const h = await load({ host: PROD });
    assert.equal(h.calls.length, 0); noDemo(h, 'prod/no-cfg');
    assert.match(h.text(), /Chưa có đánh giá nào được hiển thị\./);
    await h.clickWrite();
    assert.match(h.dialog().textContent, /Tính năng đang được thiết lập/);
    assert.ok(!h.texts(h.dialog()).some((t) => /DEMO|thử/i.test(t)), 'không có nút đăng nhập thử');
  });
  test('1b) Cấu hình trống/thiếu key/URL không https: coi như chưa cấu hình', async () => {
    for (const cfg of [{ url: '', key: '' }, { url: CFG.url, key: '' }, { url: '', key: CFG.key }, { url: 'http://abc.supabase.co', key: CFG.key }, { url: 'javascript:alert(1)', key: CFG.key }]) {
      const h = await load({ host: PROD, cfg }); assert.equal(h.calls.length, 0, JSON.stringify(cfg)); noDemo(h, JSON.stringify(cfg));
    }
  });
  test('2) Production CÓ cấu hình: lấy dữ liệu thật từ reviews_public bằng anon key, không DEMO', async () => {
    const h = await load({ host: PROD, cfg: CFG, fetch: liveHandler([REV(1), REV(2)]) });
    assert.equal(h.calls.length, 1); assert.equal(h.calls[0].method, 'GET'); assert.match(h.calls[0].url, /^https:\/\/abcdefghijklmnop\.supabase\.co\/rest\/v1\/reviews_public\?/);
    assert.equal(h.calls[0].headers.apikey, CFG.key); assert.equal(h.calls[0].headers.Authorization, 'Bearer ' + CFG.key);
    assert.match(h.text(), /2 đánh giá/); assert.match(h.text(), /Khách Thật 1/); noDemo(h, 'prod/cfg');
  });
  test('3) Production + ?reviews-live=1: hành vi như bình thường (không còn là công tắc)', async () => {
    const a = await load({ host: PROD, cfg: CFG, search: '?reviews-live=1', fetch: liveHandler([REV(1)]) });
    assert.equal(a.calls.length, 1); assert.match(a.text(), /Khách Thật 1/); noDemo(a, 'prod/live');
    const b = await load({ host: PROD, search: '?reviews-live=1' }); assert.equal(b.calls.length, 0); noDemo(b, 'prod/live/no-cfg');
    assert.match(b.text(), /Chưa có đánh giá nào được hiển thị\./);
  });
  test('4) Production + query demo (mọi biến thể) KHÔNG bật DEMO', async () => {
    for (const search of ['?reviews-demo=1', '?x=1&reviews-demo=1', '?reviews-demo=1&y=2', '?reviews-demo=1&reviews-live=1']) {
      const a = await load({ host: PROD, search }); noDemo(a, 'prod/' + search); assert.equal(a.calls.length, 0);
      const b = await load({ host: PROD, search, cfg: CFG, fetch: liveHandler([REV(1)]) }); noDemo(b, 'prod+cfg/' + search); assert.match(b.text(), /Khách Thật 1/);
      await a.clickWrite(); assert.ok(!a.texts(a.dialog()).some((t) => /DEMO/.test(t)));
    }
  });
  test('4b) Host giả dạng localhost KHÔNG được coi là môi trường dev', async () => {
    for (const host of ['localhost.evil.com', 'evil-localhost', 'notlocalhost', '127.0.0.1.nip.io', 'sub.localhost', '', 'localhost.', 'LOCALHOST.example.com', 'gearrunway.github.io']) {
      const h = await load({ host, search: '?reviews-demo=1' }); noDemo(h, 'host=' + JSON.stringify(host));
    }
  });
  test('5) Development (localhost/127.0.0.1/[::1]) + ?reviews-demo=1: DEMO hợp lệ, dữ liệu giả gắn nhãn (DEMO), nút thử có mặt', async () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      const h = await load({ host, search: '?reviews-demo=1' });
      assert.equal(h.calls.length, 0); assert.match(h.text(), /40 đánh giá/); assert.match(h.text(), /Minh Anh \(DEMO\)/); assert.ok(h.storage.has('gear-demo-reviews-v3'));
      assert.ok(h.logs.warn.some((w) => /DEMO/.test(w)), 'cảnh báo console khi vào DEMO');
      await h.clickWrite(); assert.ok(h.texts(h.dialog()).includes('Đăng nhập thử (DEMO)'));
    }
  });
  test('5b) Development KHÔNG có ?reviews-demo=1: không DEMO (chưa cấu hình => trống; có cấu hình => live)', async () => {
    const a = await load({ host: 'localhost' }); noDemo(a, 'dev/no-flag'); assert.equal(a.calls.length, 0);
    const b = await load({ host: 'localhost', cfg: CFG, fetch: liveHandler([REV(1)]) }); noDemo(b, 'dev/cfg'); assert.equal(b.calls.length, 1); assert.match(b.text(), /Khách Thật 1/);
    const c = await load({ host: 'localhost', cfg: { url: 'http://localhost:54321', key: CFG.key }, fetch: liveHandler([REV(1)]) }); assert.equal(c.calls.length, 1, 'dev cho phép http://localhost');
    const d = await load({ host: PROD, cfg: { url: 'http://localhost:54321', key: CFG.key } }); assert.equal(d.calls.length, 0, 'production không cho http://localhost');
  });
  test('6a) API lỗi mạng: báo lỗi, KHÔNG rơi về DEMO', async () => {
    const h = await load({ host: PROD, cfg: CFG, fetch: () => { throw new TypeError('Failed to fetch'); } });
    assert.match(h.text(), /Không tải được đánh giá lúc này/); noDemo(h, 'net-error'); assert.equal(h.calls.length, 1);
  });
  test('6b) API trả HTTP 500/401/403: báo lỗi, KHÔNG DEMO', async () => {
    for (const status of [500, 502, 401, 403]) { const h = await load({ host: PROD, cfg: CFG, fetch: () => ({ status, json: { message: 'x' } }) }); assert.match(h.text(), /Không tải được đánh giá lúc này/, 'status ' + status); noDemo(h, 'http-' + status); }
  });
  test('6c) API timeout (fetch treo): sau 15 giây huỷ yêu cầu, báo lỗi, KHÔNG DEMO', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const h = await load({ host: PROD, cfg: CFG, fetch: () => 'HANG' });
    assert.equal(h.calls.length, 1); assert.doesNotMatch(h.text(), /Không tải được/, 'chưa hết hạn: chưa báo lỗi');
    mock.timers.tick(14999); await h.flush(); assert.doesNotMatch(h.text(), /Không tải được/);
    mock.timers.tick(2); await h.flush();
    assert.equal(h.calls[0].signal.aborted, true, 'yêu cầu bị huỷ'); assert.match(h.text(), /Không tải được đánh giá lúc này/); noDemo(h, 'timeout');
  });
  test('6d) Lỗi API trên trang /reviews (renderPage) cũng không rơi về DEMO', async () => {
    const h = await load({ host: PROD, cfg: CFG, page: 'page', fetch: () => ({ status: 500, json: {} }) });
    assert.match(h.root.textContent, /Không tải được đánh giá lúc này/); noDemo(h, 'page-error');
  });
  test('7) Không có review: trạng thái rỗng (trang chủ và trang /reviews)', async () => {
    const h = await load({ host: PROD, cfg: CFG, fetch: liveHandler([]) }); assert.match(h.text(), /Chưa có đánh giá nào\. Hãy là người đầu tiên/); assert.match(h.text(), /0 đánh giá/);
    const p = await load({ host: PROD, cfg: CFG, page: 'page', fetch: liveHandler([]) }); assert.match(p.root.textContent, /Chưa có đánh giá nào\./); noDemo(p, 'empty-page');
  });
  test('8) Dữ liệu/phiên DEMO còn sót trong trình duyệt khách cũ bị dọn; không gửi "Bearer demo"', async () => {
    const st = { 'gear-demo-reviews-v3': '[{"id":"x"}]', 'gear-auth-v1': JSON.stringify({ access_token: 'demo', user: { id: 'demo-me' } }) };
    const h = await load({ host: PROD, cfg: CFG, storage: st, fetch: liveHandler([REV(1)]) });
    assert.equal(h.storage.has('gear-demo-reviews-v3'), false); assert.equal(h.storage.has('gear-auth-v1'), false);
    assert.ok(h.calls.every((c) => !/demo/.test(c.headers.Authorization)));
    const real = await load({ host: PROD, cfg: CFG, storage: session('u1'), fetch: liveHandler([]) }); assert.equal(real.storage.has('gear-auth-v1'), true, 'phiên thật không bị xoá nhầm');
  });
  test('9) Khoá bí mật bị từ chối ở frontend (service_role JWT, sb_secret_): coi như chưa cấu hình', async () => {
    for (const key of [jwt('service_role'), 'sb_secret_' + 'abcdefgh12345678']) {   // ghép lúc chạy: không để chuỗi bí mật hoàn chỉnh trong tệp
      const h = await load({ host: PROD, cfg: { url: CFG.url, key }, fetch: liveHandler([REV(1)]) });
      assert.equal(h.calls.length, 0, 'không gửi khoá bí mật đi đâu cả'); assert.ok(h.logs.error.some((e) => /Khoá bí mật/.test(e))); noDemo(h, 'secret-key');
      await h.clickWrite(); assert.match(h.dialog().textContent, /Tính năng đang được thiết lập/);
    }
    const ok = await load({ host: PROD, cfg: { url: CFG.url, key: jwt('anon') }, fetch: liveHandler([REV(1)]) }); assert.equal(ok.calls.length, 1, 'anon key hợp lệ vẫn dùng được');
  });
});

describe('P0.2 – Tương thích RBAC (thành viên không xoá; ghi đúng cột; lỗi được xử lý rõ ràng)', () => {
  async function openForm(extra) {
    const calls = [];
    const h = await load(Object.assign({ host: PROD, cfg: CFG, storage: session('u1'), fetch: (req) => { calls.push(req); return liveHandler([])(req); } }, extra));
    await h.clickWrite(); return h;
  }
  async function submit(h, rating) {
    const d = h.dialog(), form = d.querySelector('form');
    d.querySelectorAll('.gr-rate__s')[rating - 1].onclick();
    form.querySelectorAll('input')[0].value = 'Tiêu đề'; form.querySelector('textarea').value = 'Nội dung đánh giá đủ dài.';
    form.onsubmit({ preventDefault() {} }); await h.flush(); return form.querySelector('.gr-msg');
  }
  const successToast = (h) => h.toasts().some((t) => /Đã gửi/.test(t));
  const writes = (h) => h.calls.filter((c) => c.method !== 'GET');

  test('Form viết đánh giá: KHÔNG có nút xoá (lần đầu và khi sửa), có ghi chú liên hệ cửa hàng', async () => {
    const h1 = await openForm(); assert.ok(!h1.texts(h1.dialog()).some((t) => /xóa|xoá/i.test(t)));
    const mine = REV(1, { status: 'pending', user_id: 'u1' });
    const h2 = await load({ host: PROD, cfg: CFG, storage: session('u1'), fetch: (req) => (/reviews\?select=/.test(req.url) ? { status: 200, json: [mine] } : { status: 200, json: [] }) });
    await h2.clickWrite();
    assert.match(h2.dialog().textContent, /Sửa đánh giá của bạn/); assert.ok(!h2.texts(h2.dialog()).some((t) => /xóa|xoá/i.test(t)), 'không còn nút xoá khi sửa');
    assert.match(h2.dialog().textContent, /Cần gỡ đánh giá\? Vui lòng liên hệ cửa hàng\./); assert.ok(h2.texts(h2.dialog()).includes('Đăng xuất'));
  });
  test('Gửi review: đúng MỘT POST upsert, body chỉ gồm rating/title/content, Authorization là token của thành viên, KHÔNG có DELETE/PATCH', async () => {
    const h = await load({ host: PROD, cfg: CFG, storage: session('u1'), fetch: (req) => (req.method === 'POST' ? { status: 201, json: [{ id: 'new', rating: 5 }] } : { status: 200, json: [] }) });
    await h.clickWrite(); const msg = await submit(h, 5);
    const w = writes(h); assert.equal(w.length, 1); assert.equal(w[0].method, 'POST'); assert.match(w[0].url, /\/rest\/v1\/reviews\?on_conflict=user_id$/);
    assert.deepEqual(Object.keys(w[0].body).sort(), ['content', 'rating', 'title']); assert.equal(w[0].body.rating, 5);
    for (const forbidden of ['user_id', 'status', 'is_demo', 'verified', 'created_at', 'updated_at', 'id']) assert.ok(!(forbidden in w[0].body), 'không gửi ' + forbidden);
    assert.equal(w[0].headers.Authorization, 'Bearer tok-u1'); assert.match(w[0].headers.Prefer, /merge-duplicates/);
    assert.ok(h.calls.every((c) => c.method === 'GET' || c.method === 'POST'), 'không có DELETE/PATCH/PUT'); assert.ok(successToast(h)); assert.equal(msg.className.includes('is-bad'), false);
  });
  const failCases = [
    ['401 token hết hạn (PGRST301)', { status: 401, json: { code: 'PGRST301', message: 'JWT expired' } }, /Phiên đăng nhập đã hết hạn/, true],
    ['401 không mã', { status: 401, json: { message: 'Unauthorized' } }, /Phiên đăng nhập đã hết hạn/, true],
    ['403 / 42501 không có quyền', { status: 403, json: { code: '42501', message: 'permission denied for table reviews' } }, /không có quyền/, false],
    ['401 / 42501 (permission denied dạng anon)', { status: 401, json: { code: '42501', message: 'permission denied' } }, /Phiên đăng nhập đã hết hạn/, true],
    ['400 rate_limited (trigger 30s)', { status: 400, json: { message: 'rate_limited' } }, /đợi 30 giây/, false],
    ['400 vi phạm CHECK (23514)', { status: 400, json: { code: '23514', message: 'violates check constraint' } }, /Nội dung chưa hợp lệ/, false],
    ['429 quá nhiều yêu cầu', { status: 429, json: {} }, /quá nhiều yêu cầu/i, false],
    ['500 lỗi máy chủ', { status: 500, json: {} }, /Máy chủ đang gặp sự cố/, false],
    ['200 nhưng KHÔNG trả hàng nào (không xác nhận được)', { status: 200, json: [] }, /CHƯA được ghi nhận/, false],
    ['201 nhưng body không phải mảng', { status: 201, json: { ok: true } }, /CHƯA được ghi nhận/, false],
  ];
  for (const [name, res, re, clears] of failCases) {
    test('Lỗi ' + name + ': thông báo đúng, KHÔNG toast thành công giả' + (clears ? ', xoá phiên' : ', giữ phiên'), async () => {
      const h = await load({ host: PROD, cfg: CFG, storage: session('u1'), fetch: (req) => (req.method === 'POST' ? res : { status: 200, json: [] }) });
      await h.clickWrite(); const msg = await submit(h, 4);
      assert.match(msg.textContent, re); assert.ok(msg.className.includes('is-bad')); assert.equal(successToast(h), false, 'không được báo thành công');
      assert.equal(h.storage.has('gear-auth-v1'), !clears); assert.equal(h.calls.filter((c) => c.method === 'POST').length, 1, 'không tự thử lại âm thầm');
    });
  }
  test('Mất kết nối / timeout khi gửi: báo "chưa được gửi", không toast thành công', async () => {
    const h = await load({ host: PROD, cfg: CFG, storage: session('u1'), fetch: (req) => { if (req.method === 'POST') throw new TypeError('Failed to fetch'); return { status: 200, json: [] }; } });
    await h.clickWrite(); const msg = await submit(h, 5); assert.match(msg.textContent, /Không kết nối được máy chủ.*chưa được gửi/); assert.equal(successToast(h), false);
    mock.timers.enable({ apis: ['setTimeout'] });
    const t = await load({ host: PROD, cfg: CFG, storage: session('u1'), fetch: (req) => (req.method === 'POST' ? 'HANG' : { status: 200, json: [] }) });
    await t.clickWrite(); const d = t.dialog(), form = d.querySelector('form'); d.querySelectorAll('.gr-rate__s')[2].onclick(); form.querySelector('textarea').value = 'Nội dung đánh giá đủ dài.'; form.onsubmit({ preventDefault() {} }); await t.flush();
    mock.timers.tick(15001); await t.flush(); assert.match(form.querySelector('.gr-msg').textContent, /phản hồi quá lâu.*chưa được gửi/); assert.equal(successToast(t), false);
  });
  test('Mở form khi token đã hết hạn (mine → 401): xoá phiên và quay lại màn đăng nhập; mine → 500: báo lỗi, không crash', async () => {
    const a = await load({ host: PROD, cfg: CFG, storage: session('u1'), fetch: (req) => (/reviews\?select=/.test(req.url) ? { status: 401, json: { code: 'PGRST301', message: 'JWT expired' } } : { status: 200, json: [] }) });
    await a.clickWrite(); assert.equal(a.storage.has('gear-auth-v1'), false); assert.match(a.dialog().textContent, /Đăng nhập để viết đánh giá/); assert.ok(a.texts(a.dialog()).includes('Tiếp tục với Google')); assert.ok(!a.texts(a.dialog()).some((t) => /DEMO/.test(t)));
    const b = await load({ host: PROD, cfg: CFG, storage: session('u1'), fetch: (req) => (/reviews\?select=/.test(req.url) ? { status: 500, json: {} } : { status: 200, json: [] }) });
    await b.clickWrite(); assert.match(b.dialog().textContent, /Máy chủ đang gặp sự cố/); assert.equal(b.storage.has('gear-auth-v1'), true);
  });
  test('Phiên hết hạn phía client (expires_at đã qua) không được dùng để gọi API', async () => {
    const st = { 'gear-auth-v1': JSON.stringify({ access_token: 'old', expires_at: 1000, user: { id: 'u1' } }) };
    const h = await load({ host: PROD, cfg: CFG, storage: st, fetch: liveHandler([]) }); await h.clickWrite();
    assert.match(h.dialog().textContent, /Đăng nhập để viết đánh giá/); assert.ok(h.calls.every((c) => !/old/.test(c.headers.Authorization)));
  });
  test('Đăng nhập: access_token trên URL được xác thực rồi lưu; thất bại hiện thông báo; lỗi OAuth hiện thông báo', async () => {
    const ok = await load({ host: PROD, cfg: CFG, hash: '#access_token=abc&expires_in=3600', fetch: (req) => (/auth\/v1\/user/.test(req.url) ? { status: 200, json: { id: 'u9' } } : { status: 200, json: [] }) });
    assert.equal(ok.calls[0].headers.Authorization, 'Bearer abc'); assert.equal(JSON.parse(ok.storage.getItem('gear-auth-v1')).user.id, 'u9'); assert.equal(ok.location.hash, '');
    const bad = await load({ host: PROD, cfg: CFG, hash: '#access_token=abc&expires_in=3600', fetch: (req) => (/auth\/v1\/user/.test(req.url) ? { status: 401, json: { msg: 'bad' } } : { status: 200, json: [] }) });
    assert.equal(bad.storage.has('gear-auth-v1'), false); assert.ok(bad.toasts().some((t) => /Không xác thực được phiên/.test(t)));
    const oauth = await load({ host: PROD, cfg: CFG, hash: '#error=access_denied&error_description=denied', fetch: liveHandler([]) });
    assert.ok(oauth.toasts().some((t) => /Đăng nhập không thành công/.test(t))); assert.ok(oauth.calls.every((c) => !/auth\/v1\/user/.test(c.url)));
  });
  test('Chế độ DEMO (dev) vẫn hoạt động cục bộ: gửi/ sửa lưu localStorage, KHÔNG gọi mạng, KHÔNG có nút xoá', async () => {
    const h = await load({ host: 'localhost', search: '?reviews-demo=1' });
    await h.clickWrite(); h.dialog().querySelectorAll('button').find((b) => /Đăng nhập thử/.test(b.textContent)).onclick(); await h.flush();
    assert.ok(!h.texts(h.dialog()).some((t) => /xóa|xoá/i.test(t)));
    const msg = await submit(h, 5); assert.equal(h.calls.length, 0); assert.ok(h.toasts().some((t) => /\(DEMO\)/.test(t))); assert.equal(msg.className.includes('is-bad'), false);
  });
});

describe('Kiểm tra nguồn (tĩnh)', () => {
  test('reviews.js không có đường ghi nào ngoài POST upsert của thành viên; không có khoá bí mật / chuỗi cấm', () => {
    assert.ok(!/DELETE/.test(SRC), 'không còn DELETE'); assert.ok(!/['"]PATCH['"]|['"]PUT['"]/.test(SRC), 'không PATCH/PUT');
    assert.ok(!/reviews-live/.test(SRC), 'không còn công tắc reviews-live'); assert.ok(!/service_role['"]?\s*[:=]/.test(SRC.replace(/\/\*[\s\S]*?\*\//g, '')), 'không gán service_role');
    assert.ok(!/rpc\/admin_/.test(SRC), 'giao diện thành viên không gọi RPC admin'); assert.ok(!/store\.remove|confirm\(/.test(SRC), 'không còn luồng xoá');
    const writes = SRC.match(/method:\s*'[A-Z]+'/g) || []; assert.deepEqual(writes.sort(), ["method: 'POST'", "method: 'POST'"], 'chỉ có 2 POST: upsert review và gửi OTP đăng nhập');
    assert.ok(/IS_DEV\s*&&/.test(SRC), 'DEMO bị ràng buộc với IS_DEV'); assert.ok(!/var DEMO = !/.test(SRC), 'DEMO không còn là mặc định');
  });
  test('Đường dẫn tệp được kiểm: ' + SRC_PATH, () => { assert.ok(fs.existsSync(SRC_PATH)); });
});
