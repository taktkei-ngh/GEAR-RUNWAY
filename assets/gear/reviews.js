/*
 * reviews.js – Community Reviews cho site tĩnh GEAR RUNWAY (không cần React).
 * Dữ liệu + đăng nhập: Supabase (REST + Auth, không dùng SDK). Cấu hình: window.GEAR.reviews {url, key} (CHỈ anon key; khoá bí mật bị từ chối).
 * Production (mọi host KHÁC localhost): KHÔNG BAO GIỜ có DEMO. Không do query string, không do cấu hình, không do lỗi API.
 *   - Chưa cấu hình Supabase  -> trạng thái "chưa có đánh giá" / "đang được thiết lập", không dữ liệu giả.
 *   - Có cấu hình             -> dữ liệu thật từ view reviews_public. API lỗi/timeout -> báo lỗi, KHÔNG rơi về DEMO.
 * Chế độ DEMO (chỉ để phát triển): host là localhost/127.0.0.1/[::1] VÀ có ?reviews-demo=1. Dữ liệu giả gắn nhãn "(DEMO)", lưu trong localStorage.
 * Quyền ghi của thành viên (khớp RBAC của DB): chỉ POST (upsert) rating/title/content. KHÔNG có xoá; kiểm duyệt/xoá là việc của admin qua RPC
 * admin_set_review_status / admin_delete_review (không có giao diện admin trong tệp này).
 * Mọi nội dung người dùng chỉ được chèn bằng textContent (chống XSS).
 */
(function () {
  'use strict';
  var CFG = (window.GEAR && window.GEAR.reviews) || {};
  var IS_DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  var DEMO = IS_DEV && /[?&]reviews-demo=1(?:&|$)/.test(location.search);
  var API_TIMEOUT_MS = 15000;
  /* Khoá bí mật (service_role / sb_secret_) tuyệt đối không được nằm ở frontend: nếu cấu hình nhầm thì coi như CHƯA cấu hình. */
  function isSecretKey(k) {
    if (/^sb_secret_/i.test(k)) return true;
    try { var p = k.split('.'); if (p.length === 3) { var j = JSON.parse(atob(p[1].replace(/-/g, '+').replace(/_/g, '/'))); if (j && /service_role/.test(String(j.role))) return true; } } catch (e) {}
    return false;
  }
  function cfgOk(c) {
    if (!(c && c.url && c.key)) return false;
    if (!/^https:\/\//i.test(c.url) && !(IS_DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(c.url))) return false;
    if (isSecretKey(String(c.key))) { try { console.error('[reviews] Khoá bí mật không được dùng ở frontend – bỏ qua cấu hình Supabase.'); } catch (e) {} return false; }
    return true;
  }
  var LIVE = !DEMO && cfgOk(CFG);
  var AUTH_KEY = 'gear-auth-v1';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ---------------- phiên đăng nhập ---------------- */
  var session = null;
  function loadSession() { try { session = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch (e) { session = null; } if (session && !(session.user && session.user.id)) session = null; if (session && session.expires_at && session.expires_at * 1000 < Date.now() && !DEMO) session = null; }
  /* Trước đây DEMO là mặc định trên mọi host: dọn dữ liệu/phiên DEMO còn sót trong trình duyệt khách (token "demo" sẽ bị server từ chối 401). */
  function purgeDemoResidue() { if (DEMO) return; try { localStorage.removeItem('gear-demo-reviews-v3'); var s = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); if (s && s.access_token === 'demo') localStorage.removeItem(AUTH_KEY); } catch (e) {} }
  function saveSession(s) { session = s; try { s ? localStorage.setItem(AUTH_KEY, JSON.stringify(s)) : localStorage.removeItem(AUTH_KEY); } catch (e) {} }
  function consumeHash() {
    if (!LIVE) return Promise.resolve();
    if (/[#&]error(_description)?=/.test(location.hash)) { history.replaceState(null, '', location.pathname + location.search); toast('Đăng nhập không thành công. Vui lòng thử lại.', true); return Promise.resolve(); }
    if (location.hash.indexOf('access_token=') < 0) return Promise.resolve();
    var p = new URLSearchParams(location.hash.slice(1));
    var tok = p.get('access_token');
    history.replaceState(null, '', location.pathname + location.search);
    return api('/auth/v1/user', { token: tok }).then(function (u) {
      if (!u || !u.id) throw new Error('bad-user');
      saveSession({ access_token: tok, expires_at: Math.floor(Date.now() / 1000) + Number(p.get('expires_in') || 3600), user: { id: u.id } });
    }).catch(function () { toast('Không xác thực được phiên đăng nhập. Vui lòng đăng nhập lại.', true); });
  }
  function api(path, o) {
    o = o || {};
    var h = { apikey: CFG.key, Authorization: 'Bearer ' + (o.token || (session && session.access_token) || CFG.key), 'Content-Type': 'application/json' };
    if (o.prefer) h.Prefer = o.prefer;
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, API_TIMEOUT_MS) : null;
    function done() { if (timer) clearTimeout(timer); }
    return fetch(CFG.url.replace(/\/$/, '') + path, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined, signal: ctl ? ctl.signal : undefined }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) { var err = new Error((j && (j.message || j.msg || j.error_description)) || ('HTTP ' + r.status)); err.status = r.status; err.code = j && j.code; throw err; }
        return j;
      });
    }, function (e) { var er = new Error(e && e.name === 'AbortError' ? 'timeout' : 'network'); er.timeout = !!(e && e.name === 'AbortError'); throw er; })
      .then(function (v) { done(); return v; }, function (e) { done(); throw e; });
  }
  /* Thông báo lỗi cho người dùng (không lộ chi tiết máy chủ). Lỗi không có status = mất kết nối. */
  function isAuthError(er) { return !!er && (er.status === 401 || er.code === 'PGRST301' || /jwt.*expired/i.test(String(er.message || ''))); }
  function humanize(er) {
    var msg = String((er && er.message) || '');
    if (er && er.unconfirmed) return 'Không xác nhận được việc lưu. Đánh giá của bạn CHƯA được ghi nhận, vui lòng thử lại.';
    if (/rate_limited/.test(msg)) return 'Bạn thao tác quá nhanh, vui lòng đợi 30 giây.';
    if (isAuthError(er)) return 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.';
    if (er && (er.status === 403 || er.code === '42501')) return 'Tài khoản của bạn không có quyền thực hiện thao tác này.';
    if (er && er.status === 429) return 'Có quá nhiều yêu cầu, vui lòng thử lại sau ít phút.';
    if (er && (er.code === '23514' || er.status === 400 || er.status === 422)) return 'Nội dung chưa hợp lệ. Hãy chọn 1–5 sao và nhập nội dung từ 10 đến 1000 ký tự.';
    if (er && er.status >= 500) return 'Máy chủ đang gặp sự cố, vui lòng thử lại sau.';
    if (er && er.timeout) return 'Máy chủ phản hồi quá lâu. Đánh giá của bạn chưa được gửi, vui lòng thử lại.';
    if (!er || !er.status) return 'Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại; đánh giá của bạn chưa được gửi.';
    return 'Có lỗi xảy ra (' + er.status + '). Vui lòng thử lại.';
  }

  /* ---------------- kho dữ liệu (live / demo) ---------------- */
  var DEMO_KEY = 'gear-demo-reviews-v3';
  function demoSeed() {
    /* Dữ liệu minh họa bằng persona hư cấu; không đại diện khách hàng thật. */
    var samples = [
      ['Minh Anh', 'Mình lấy con VXE R1, cầm nhẹ hơn con chuột cũ khá nhiều. Dùng vài hôm thấy ổn, nhất là chơi FPS.', 'VXE R1', 5, 3],
      ['Quốc Bảo', 'Aula F75 gõ nghe đã tai thật. Lúc đầu mình hơi ngại layout nhưng dùng một buổi là quen.', 'Aula F75', 5, 8],
      ['Hải Nam', 'Shop tư vấn đúng nhu cầu, không cố đẩy lên mẫu đắt hơn. Mình thích kiểu tư vấn vậy.', '', 5, 13],
      ['Thảo Vy', 'Mình mua tai nghe EG280. Âm game nghe rõ hướng, mic nói chuyện Discord cũng ổn. Dây hơi dài với góc bàn mình một chút.', 'SIMGOT EG280', 5, 18],
      ['Tuấn Kiệt', 'Đóng gói chắc tay, hộp không bị móp. Hàng nhận được nhìn đúng tình trạng như lúc trao đổi.', '', 5, 24],
      ['Đức Minh', 'MCHOSE A7 V2 Pro form vừa tay mình, click khá nhẹ. Pin thì mình vẫn đang theo dõi thêm.', 'Chuột MCHOSE', 5, 29],
      ['Ngọc Hân', 'Lần đầu mua gear cũ nên hỏi hơi nhiều :)) được gửi thêm ảnh trước khi chốt nên yên tâm hơn.', '', 5, 35],
      ['Gia Bảo', 'Bàn phím Hi75C Pro nhìn ngoài đẹp hơn mình nghĩ. Hoàn thiện ổn trong tầm giá.', 'LEOBOG Hi75C Pro', 5, 41],
      ['Phúc Khang', 'Mình dùng EW300 nghe nhạc với chơi game đều được. Đeo lâu không bị cấn tai như con trước.', 'SIMGOT EW300', 5, 46],
      ['Khánh Linh', 'Web xem trên điện thoại khá dễ, ảnh sản phẩm rõ. Mình tìm được món cần xem mà không phải bấm quá nhiều.', '', 5, 52],
      ['Hoàng Long', 'Con ATK Mercury M1 di khá mượt, phần feet trượt ổn trên pad vải của mình. Chưa có gì để chê.', 'ATK Mercury M1', 5, 58],
      ['Mai Phương', 'Mình hỏi về tình trạng sản phẩm và được giải thích khá kỹ. Có ảnh thực tế để xem trước là điểm cộng.', '', 5, 64],
      ['Trọng Nghĩa', 'GK KUNTEN PRO nghe vocal khá rõ. Mình dùng điện thoại nên chọn bản USB-C, cắm vào nhận luôn.', 'GK KUNTEN PRO', 5, 70],
      ['Nhật Minh', 'Mua pad về màu nhìn ngoài hơi khác màn hình một chút, nhưng chất liệu và đường may ổn.', 'Mousepad', 4, 76],
      ['Bảo Trân', 'Mình thích cách shop ghi rõ tình trạng từng món. Đỡ phải đoán hàng đã qua sử dụng tới mức nào.', '', 5, 82],
      ['Anh Khoa', 'AULA WIN60 nhỏ gọn, để bàn ít chiếm chỗ. Gõ văn bản cả ngày vẫn thấy thoải mái.', 'AULA WIN60', 5, 88],
      ['Thanh Tùng', 'Chuột nhận về sạch sẽ, các nút bấm hoạt động bình thường. Mình test mấy hôm rồi mới lên đánh giá.', '', 5, 94],
      ['Đình Phong', 'Mình chọn EK75 vì thích dáng đơn giản. Build chắc, gõ không bị ọp ẹp.', 'EK75', 5, 101],
      ['Uyên Nhi', 'Có hỏi shop so sánh hai mẫu tai nghe, được trả lời khá dễ hiểu dù mình không rành thông số.', '', 5, 108],
      ['Tiến Đạt', 'Razer V3 Pro cầm vừa tay, tracking ổn. Ngoại hình thực tế có vài dấu rất nhẹ đúng như ảnh đã gửi.', 'Razer V3 Pro', 5, 115],
      ['Quang Huy', 'Mình mua để nâng cấp góc máy ở nhà. Xem mục setup trên web cũng có thêm ý tưởng phối màu.', '', 5, 122],
      ['Yến Nhi', 'Sản phẩm dùng ổn, shop phản hồi tin nhắn nhanh. Mong sau này có thêm nhiều mẫu pad hơn.', '', 5, 129],
      ['Văn Long', 'Misheng Gemini đeo khá nhẹ. Mic đủ dùng cho call và chơi game, mình không yêu cầu quá cao ở phần này.', 'MISHENG GEMINI', 5, 136],
      ['Đăng Khoa', 'Mình đặt chuột ATK X1, form đối xứng nên đổi từ chuột cũ qua không mất thời gian làm quen.', 'ATK X1', 5, 143],
      ['Hồng Nhung', 'Trang sản phẩm có thông số nên dễ đối chiếu trước khi hỏi. Giao diện nhìn sạch, không bị rối mắt.', '', 5, 150],
      ['Trung Hiếu', 'Bàn phím S75 Pro gõ khá chắc. Mình thích cảm giác phím hơn chiếc membrane dùng trước đó.', 'AULA S75 Pro', 5, 157],
      ['Đức Anh', 'Hàng tới đúng mẫu mình chốt. Mình có nhắn hỏi thêm cách vệ sinh thì shop cũng hướng dẫn.', '', 5, 164],
      ['Minh Thư', 'Mình mua Logitech SPL-2 làm quà. Người nhận dùng mấy tuần rồi chưa thấy vấn đề gì.', 'Logitech SPL-2', 5, 171],
      ['Bảo Khánh', 'Chọn được gear phù hợp ngân sách là vui rồi. Shop tư vấn vừa đủ, không nhắn dồn dập.', '', 5, 178],
      ['Phương Anh', 'Mình dùng Chosen Pad với feet PTFE, rê khá đều. Bề mặt cần vài hôm để quen tay.', 'Chosen Pad', 5, 185],
      ['Duy Khánh', 'Nhận hàng đủ phụ kiện như đã trao đổi. Mình đánh giá cao việc chụp ảnh món thực tế trước khi gửi.', '', 5, 192],
      ['Hoài Nam', 'Air 68 gọn bàn thật, hợp setup nhỏ. Lúc mới dùng mình bấm nhầm vài phím do layout nhưng giờ quen rồi.', 'Air 68', 5, 199],
      ['Kim Ngân', 'Mình không rành gear nên phần danh mục và mô tả trên web giúp lọc mẫu nhanh hơn.', '', 5, 206],
      ['Hữu Phước', 'Mình mua EK75 Pro, kết nối và các phím đều ổn sau khi test. Đóng gói cũng cẩn thận.', 'EK75 Pro', 5, 213],
      ['Thanh Nhàn', 'Tư vấn nhiệt tình, trả lời đúng câu mình hỏi. Website có thể thêm ảnh góc cận sản phẩm nữa thì tốt.', '', 5, 220],
      ['Vĩnh Phát', 'A7 Ultra form công thái học hợp tay mình. Dùng làm việc nhiều giờ thấy đỡ mỏi hơn chuột cũ.', 'MCHOSE A7 Ultra', 5, 227],
      ['Khải Nguyên', 'Sản phẩm ổn, chỉ là thời gian vận chuyển lâu hơn mình dự tính một chút. Còn lại không có vấn đề.', '', 4, 234],
      ['Thùy Dương', 'Mình thích cách shop trao đổi trước khi chốt đơn, nhất là với hàng like new thì xem ảnh thực tế rất cần.', '', 5, 241],
      ['Hoàng Phúc', 'Mua Mad 68R để mang đi học, kích thước gọn. Dùng vài tuần thấy phù hợp với nhu cầu của mình.', 'MAD 68R', 5, 248],
      ['Gia Linh', 'Nhìn chung trải nghiệm tốt. Mình chỉ mong phần lọc sản phẩm có thêm lựa chọn theo mức giá.', '', 4, 255]
    ];
    return samples.map(function (v, i) {
      return {
        id: 'project-demo-' + (i + 1),
        user_id: 'project-demo-user-' + (i + 1),
        rating: v[3],
        title: v[2],
        content: v[1],
        created_at: new Date(Date.now() - v[4] * 86400000).toISOString(),
        display_name: v[0] + ' (DEMO)',
        verified: false,
        demo: true
      };
    });
  }
  var store = {
    list: function () {
      if (DEMO) { var d; try { d = JSON.parse(localStorage.getItem(DEMO_KEY)); } catch (e) {} if (!d) { d = demoSeed(); try { localStorage.setItem(DEMO_KEY, JSON.stringify(d)); } catch (e) {} } return Promise.resolve(d.filter(function (x) { return x.status !== 'pending'; })); }
      if (!LIVE) return Promise.resolve([]);
      return api('/rest/v1/reviews_public?select=*&order=created_at.desc&limit=500');
    },
    mine: function () {
      if (!session) return Promise.resolve(null);
      if (DEMO) { var d = JSON.parse(localStorage.getItem(DEMO_KEY) || '[]'); return Promise.resolve(d.filter(function (x) { return x.user_id === session.user.id; })[0] || null); }
      return api('/rest/v1/reviews?select=*&user_id=eq.' + encodeURIComponent(session.user.id)).then(function (r) { return r[0] || null; });
    },
    save: function (v) {
      if (DEMO) { var d = JSON.parse(localStorage.getItem(DEMO_KEY) || '[]'); var i = d.findIndex(function (x) { return x.user_id === session.user.id; }); var rec = { id: i >= 0 ? d[i].id : 'demo-me', user_id: session.user.id, rating: v.rating, title: v.title, content: v.content, created_at: new Date().toISOString(), display_name: 'Bạn (DEMO)', verified: false, demo: true }; if (i >= 0) d[i] = rec; else d.unshift(rec); localStorage.setItem(DEMO_KEY, JSON.stringify(d)); return Promise.resolve(rec); }
      /* user_id KHÔNG gửi từ frontend: server tự gán auth.uid() */
      return api('/rest/v1/reviews?on_conflict=user_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=representation', body: { rating: v.rating, title: v.title || null, content: v.content } }).then(function (res) {
        if (!Array.isArray(res) || !res.length) { var e = new Error('unconfirmed'); e.unconfirmed = true; throw e; }   /* 2xx nhưng không có hàng trả về => không báo thành công giả */
        return res[0];
      });
    }
    /* Không có remove(): RBAC của DB không cho thành viên xoá review. Xoá/kiểm duyệt là việc của admin qua RPC admin_delete_review. */
  };

  /* ---------------- thành phần giao diện ---------------- */
  function hue(id) { var h = 0; for (var i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 2654435761) >>> 0; h ^= h >>> 15; return (h >>> 0) % 360; }
  function avatar(r) {
    var a = el('span', 'gr-avatar');
    var name = (r.display_name || '').trim();
    if (r.avatar_url && /^https:\/\//.test(r.avatar_url)) {
      var im = new Image(); im.alt = ''; im.referrerPolicy = 'no-referrer'; im.loading = 'lazy'; im.src = r.avatar_url;
      im.onerror = function () { im.remove(); fallback(); }; a.appendChild(im);
    } else fallback();
    function fallback() { a.textContent = (name ? name.charAt(0) : 'T').toUpperCase(); a.style.background = 'hsl(' + hue(String(r.user_id || r.id)) + ' 55% 42%)'; }
    return a;
  }
  function stars(n) { var s = el('span', 'gr-stars'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', n + ' trên 5 sao'); s.textContent = '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); return s; }
  function fmtDate(iso) { try { return new Date(iso).toLocaleDateString('vi-VN', { year: 'numeric', month: 'short', day: 'numeric' }); } catch (e) { return ''; } }
  function card(r, hidden) {
    var c = el('article', 'gr-card');
    if (hidden) c.setAttribute('aria-hidden', 'true');
    c.appendChild(stars(r.rating));
    if (r.title) c.appendChild(el('h3', 'gr-card__title', r.title));
    c.appendChild(el('p', 'gr-card__text', r.content));
    var by = el('div', 'gr-card__by'); by.appendChild(avatar(r));
    var meta = el('div', 'gr-card__meta'); var nm = el('span', 'gr-card__name', r.display_name || 'Thành viên');
    if (r.verified) { var v = el('span', 'gr-verified', '✓ Thành viên đã xác thực'); nm.appendChild(document.createTextNode(' ')); meta.appendChild(nm); meta.appendChild(v); } else meta.appendChild(nm);
    meta.appendChild(el('time', 'gr-card__date', fmtDate(r.created_at)));
    by.appendChild(meta); c.appendChild(by); return c;
  }
  function avg(list) { return list.length ? list.reduce(function (s, r) { return s + r.rating; }, 0) / list.length : 0; }

  /* ---------------- trang chủ: hàng chạy ngang (theo component gốc) ---------------- */
  function scroller(items, speed, dir, host) {
    var wrap = el('div', 'gr-scroller'); var track = el('div', 'gr-track' + (dir === 'right' ? ' is-rev' : '')); track.style.setProperty('--scroll-duration', speed);
    var g1 = el('div', 'gr-group'); items.forEach(function (r) { g1.appendChild(card(r)); });
    track.appendChild(g1); wrap.appendChild(track); host.appendChild(wrap);
    /* lặp nhóm cho tới khi rộng hơn khung -> vòng lặp liền mạch, không có khoảng trống */
    var need = host.clientWidth * 1.05, guard = 0, base = items.slice();
    while (g1.scrollWidth < need && guard++ < 8) base.forEach(function (r) { g1.appendChild(card(r, true)); });
    var g2 = g1.cloneNode(true); g2.setAttribute('aria-hidden', 'true'); track.appendChild(g2);
  }
  function renderHome(root, list) {
    var n = list.length, a = avg(list);
    $('[data-gr-avg]', root).textContent = n ? a.toFixed(1) : '–';
    $('[data-gr-stars]', root).textContent = n ? '★★★★★'.slice(0, Math.round(a)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(a)) : '☆☆☆☆☆';
    $('[data-gr-count]', root).textContent = n + ' đánh giá';
    var rows = $('[data-gr-rows]', root); rows.textContent = '';
    if (!n) {
      var msg = el('p', 'gr-empty', LIVE || DEMO ? 'Chưa có đánh giá nào. Hãy là người đầu tiên chia sẻ trải nghiệm của bạn.' : 'Chưa có đánh giá nào được hiển thị.');
      rows.appendChild(msg); return;
    }
    if (n < 3) { var st = el('div', 'gr-static'); list.forEach(function (r) { st.appendChild(card(r)); }); rows.appendChild(st); return; }
    var k = n >= 9 ? 3 : n >= 6 ? 2 : 1, buckets = []; for (var i = 0; i < k; i++) buckets.push([]);
    list.forEach(function (r, i) { buckets[i % k].push(r); });
    var speeds = ['50s', '40s', '60s'];
    buckets.forEach(function (b, i) { scroller(b, speeds[i], i % 2 ? 'right' : 'left', rows); });
  }

  /* ---------------- modal viết đánh giá ---------------- */
  var dlg = null;
  function toast(msg, bad) { var t = el('div', 'gr-toast' + (bad ? ' is-bad' : ''), msg); t.setAttribute('role', 'status'); document.body.appendChild(t); setTimeout(function () { t.classList.add('is-in'); }, 10); setTimeout(function () { t.remove(); }, 4200); }
  function ensureDialog() {
    if (dlg) return dlg;
    dlg = el('dialog', 'gr-dialog'); dlg.innerHTML = '';
    var x = el('button', 'gr-dialog__x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Đóng'); x.onclick = function () { dlg.close(); };
    dlg.appendChild(x); dlg.appendChild(el('div', 'gr-dialog__body')); document.body.appendChild(dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    return dlg;
  }
  function openWrite(after) {
    var d = ensureDialog(), body = $('.gr-dialog__body', d); body.textContent = '';
    if (!LIVE && !DEMO) { body.appendChild(el('h2', 'gr-dialog__h', 'Tính năng đang được thiết lập')); body.appendChild(el('p', '', 'Hệ thống đánh giá chưa được kết nối cơ sở dữ liệu. Vui lòng quay lại sau hoặc liên hệ cửa hàng.')); d.showModal(); return; }
    if (!session) return loginView(body, d, after);
    body.appendChild(el('p', 'gr-loading', 'Đang tải…')); d.showModal();
    store.mine().then(function (mine) { formView(body, d, mine, after); }).catch(function (e) {
      body.textContent = '';
      if (isAuthError(e)) { saveSession(null); return loginView(body, d, after); }
      body.appendChild(el('p', 'gr-err', humanize(e)));
    });
  }
  function loginView(body, d, after) {
    body.appendChild(el('h2', 'gr-dialog__h', 'Đăng nhập để viết đánh giá'));
    body.appendChild(el('p', 'gr-sub', 'Chỉ thành viên đã đăng nhập mới có thể gửi đánh giá. Email của bạn không được hiển thị công khai.'));
    if (DEMO) {
      var b = el('button', 'gear-btn gear-btn--dark', 'Đăng nhập thử (DEMO)'); b.type = 'button';
      b.onclick = function () { saveSession({ access_token: 'demo', user: { id: 'demo-me' } }); body.textContent = ''; openWrite(after); }; body.appendChild(b);
    } else {
      var g = el('button', 'gear-btn gear-btn--dark', 'Tiếp tục với Google'); g.type = 'button';
      g.onclick = function () { location.href = CFG.url.replace(/\/$/, '') + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(location.origin + location.pathname); };
      body.appendChild(g);
      var f = el('form', 'gr-form'); var em = el('input'); em.type = 'email'; em.required = true; em.placeholder = 'Email của bạn'; em.autocomplete = 'email'; em.setAttribute('aria-label', 'Email');
      var s = el('button', 'gear-btn gear-btn--ghost-dark', 'Gửi liên kết đăng nhập'); s.type = 'submit'; var m = el('p', 'gr-msg'); m.setAttribute('aria-live', 'polite');
      f.append(em, s, m);
      f.onsubmit = function (e) { e.preventDefault(); s.disabled = true;
        api('/auth/v1/otp', { method: 'POST', body: { email: em.value.trim(), create_user: true, options: { emailRedirectTo: location.origin + location.pathname } }, token: CFG.key })
          .then(function () { m.textContent = 'Đã gửi! Hãy mở email và bấm vào liên kết để đăng nhập.'; }).catch(function (er) { m.textContent = 'Không gửi được liên kết đăng nhập. ' + humanize(er); m.className = 'gr-msg is-bad'; }).then(function () { s.disabled = false; }); };
      body.appendChild(el('p', 'gr-or', 'hoặc')); body.appendChild(f);
    }
    if (!d.open) d.showModal();
  }
  function formView(body, d, mine, after) {
    body.textContent = '';
    body.appendChild(el('h2', 'gr-dialog__h', mine ? 'Sửa đánh giá của bạn' : 'Viết đánh giá'));
    if (mine && mine.status === 'pending') body.appendChild(el('p', 'gr-note', 'Đánh giá của bạn đang chờ duyệt. Sau khi được duyệt sẽ hiển thị công khai.'));
    if (mine) body.appendChild(el('p', 'gr-note', 'Cần gỡ đánh giá? Vui lòng liên hệ cửa hàng.'));
    var f = el('form', 'gr-form'), rating = mine ? mine.rating : 0;
    var rs = el('div', 'gr-rate'); rs.setAttribute('role', 'radiogroup'); rs.setAttribute('aria-label', 'Chấm điểm');
    var btns = [1, 2, 3, 4, 5].map(function (n) { var b = el('button', 'gr-rate__s', '★'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', n + ' sao'); b.onclick = function () { rating = n; paint(); }; rs.appendChild(b); return b; });
    function paint() { btns.forEach(function (b, i) { b.classList.toggle('is-on', i < rating); b.setAttribute('aria-checked', String(i + 1 === rating)); }); } paint();
    var t = el('input'); t.maxLength = 100; t.placeholder = 'Tiêu đề (không bắt buộc)'; t.value = mine && mine.title || ''; t.setAttribute('aria-label', 'Tiêu đề');
    var c = el('textarea'); c.rows = 5; c.maxLength = 1000; c.required = true; c.minLength = 10; c.placeholder = 'Chia sẻ trải nghiệm của bạn (tối thiểu 10 ký tự)'; c.value = mine && mine.content || ''; c.setAttribute('aria-label', 'Nội dung');
    var hp = el('input'); hp.type = 'text'; hp.name = 'website'; hp.tabIndex = -1; hp.autocomplete = 'off'; hp.className = 'gr-hp'; hp.setAttribute('aria-hidden', 'true');
    var m = el('p', 'gr-msg'); m.setAttribute('aria-live', 'polite');
    var row = el('div', 'gr-actions'); var sub = el('button', 'gear-btn gear-btn--dark', mine ? 'Cập nhật đánh giá' : 'Submit Review'); sub.type = 'submit'; row.appendChild(sub);
    var lo = el('button', 'gr-del', 'Đăng xuất'); lo.type = 'button'; lo.onclick = function () { saveSession(null); d.close(); toast('Đã đăng xuất.'); }; row.appendChild(lo);
    f.append(rs, t, c, hp, m, row); body.appendChild(f);
    f.onsubmit = function (e) {
      e.preventDefault(); m.className = 'gr-msg';
      if (hp.value) return; if (!rating) { m.textContent = 'Vui lòng chọn số sao.'; m.className = 'gr-msg is-bad'; return; }
      sub.disabled = true; m.textContent = 'Đang gửi…';
      store.save({ rating: rating, title: t.value.trim(), content: c.value.trim() }).then(function () {
        toast(DEMO ? 'Đã lưu (DEMO).' : 'Đã gửi! Đánh giá sẽ hiển thị sau khi được duyệt.'); d.close(); after && after();
      }).catch(function (er) {
        m.className = 'gr-msg is-bad';
        m.textContent = humanize(er);
        if (isAuthError(er)) saveSession(null);
      }).then(function () { sub.disabled = false; });
    };
  }

  /* ---------------- trang /reviews ---------------- */
  function renderPage(root, all) {
    var state = { star: 0, q: '', sort: 'new', shown: 12 };
    var dist = $('[data-gr-dist]', root), grid = $('[data-gr-grid]', root), more = $('[data-gr-more]', root), note = $('[data-gr-result]', root);
    function head() {
      $('[data-gr-avg]', root).textContent = all.length ? avg(all).toFixed(1) : '–'; $('[data-gr-count]', root).textContent = all.length + ' đánh giá';
      var a = Math.round(avg(all)); $('[data-gr-stars]', root).textContent = all.length ? '★★★★★'.slice(0, a) + '☆☆☆☆☆'.slice(0, 5 - a) : '☆☆☆☆☆';
      dist.textContent = '';
      [5, 4, 3, 2, 1].forEach(function (s) {
        var n = all.filter(function (r) { return r.rating === s; }).length, pct = all.length ? Math.round(n / all.length * 100) : 0;
        var b = el('button', 'gr-bar' + (state.star === s ? ' is-on' : '')); b.type = 'button'; b.setAttribute('aria-pressed', String(state.star === s));
        b.appendChild(el('span', '', s + ' ★')); var tr = el('span', 'gr-bar__t'); var fi = el('span', 'gr-bar__f'); fi.style.width = pct + '%'; tr.appendChild(fi); b.appendChild(tr); b.appendChild(el('span', '', String(n)));
        b.onclick = function () { state.star = state.star === s ? 0 : s; state.shown = 12; head(); list(); }; dist.appendChild(b);
      });
    }
    function list() {
      var q = state.q.toLowerCase(), r = all.filter(function (x) { return (!state.star || x.rating === state.star) && (!q || ((x.title || '') + ' ' + x.content + ' ' + (x.display_name || '')).toLowerCase().indexOf(q) >= 0); });
      r.sort(function (a, b) { return state.sort === 'high' ? b.rating - a.rating || new Date(b.created_at) - new Date(a.created_at) : state.sort === 'low' ? a.rating - b.rating : new Date(b.created_at) - new Date(a.created_at); });
      grid.textContent = ''; r.slice(0, state.shown).forEach(function (x) { grid.appendChild(card(x)); });
      note.textContent = all.length ? (r.length ? 'Hiển thị ' + Math.min(state.shown, r.length) + ' / ' + r.length + ' đánh giá' : 'Không có đánh giá phù hợp bộ lọc.') : 'Chưa có đánh giá nào.';
      more.hidden = r.length <= state.shown;
    }
    $('[data-gr-q]', root).oninput = function (e) { state.q = e.target.value; state.shown = 12; list(); };
    $('[data-gr-sort]', root).onchange = function (e) { state.sort = e.target.value; list(); };
    more.onclick = function () { state.shown += 12; list(); };
    head(); list();
  }

  /* ---------------- khởi động ---------------- */
  function boot() {
    purgeDemoResidue();
    if (DEMO) { try { console.warn('[reviews] CHẾ ĐỘ DEMO (localhost): dữ liệu giả, chỉ lưu trong trình duyệt này.'); } catch (e) {} }
    loadSession();
    consumeHash().then(function () {
      loadSession();
      var home = $('[data-gear-reviews-home]'), page = $('[data-gear-reviews-page]');
      var root = home || page; if (!root) return;
      function refresh() {
        store.list().then(function (list) { home ? renderHome(home, list) : renderPage(page, list); })
          .catch(function () { var r = $('[data-gr-rows], [data-gr-grid]', root); if (r) { r.textContent = ''; r.appendChild(el('p', 'gr-empty', 'Không tải được đánh giá lúc này. Vui lòng thử lại sau.')); } });
      }
      refresh();
      $$('[data-gr-write]').forEach(function (b) { b.onclick = function () { openWrite(refresh); }; });
      var rz; addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { if (home) refresh(); }, 250); });
      if (location.hash === '#write') openWrite(refresh);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
