/* Thông báo cửa hàng (Store Announcement). Hiện 1 lần mỗi phiên, sau ~4 giây (đợi intro xong nếu có), không che trang, có nút X / phím Esc.
   ĐỂ GẮN FACEBOOK CHÍNH THỨC: điền URL vào FB_URL bên dưới (ví dụ "https://www.facebook.com/ten-trang").
   Khi FB_URL còn trống, nút sẽ dẫn tới trang Liên hệ (không tự bịa link). */
(function () {
  var FB_URL = '';
  var DELAY = 4000, KEY = 'gr-announce-seen';
  var me = document.currentScript; var base = '';
  if (me && me.src) base = me.src.replace(/assets\/gear\/announce\.js.*$/, '');
  try { if (sessionStorage.getItem(KEY)) return; } catch (e) {}
  var shown = false;

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  function build() {
    var url = FB_URL || (window.GEAR && GEAR.store && GEAR.store.social && GEAR.store.social.facebook) || '';
    var ext = !!url; if (!url) url = base + 'pages/contact/index.html';
    var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = base + 'assets/gear/announce.css'; document.head.appendChild(css);
    var el = document.createElement('aside');
    el.className = 'gr-ann'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'false'); el.setAttribute('aria-labelledby', 'gr-ann-t');
    el.innerHTML =
      '<button class="gr-ann__x" type="button" aria-label="Đóng thông báo"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>' +
      '<div class="gr-ann__logo"><img src="' + base + 'assets/gear/intro-cat.png" alt="GAMING RUNWAY" width="1400" height="779" decoding="async"></div>' +
      '<div class="gr-ann__head"><p class="gr-ann__eyebrow" id="gr-ann-t"><i aria-hidden="true"></i>Lưu ý từ GEAR RUNWAY</p>' +
      '<p class="gr-ann__title">Tất cả sản phẩm tại cửa hàng đều là hàng <em>Like New</em>.</p></div>' +
      '<div class="gr-ann__body"><p>Hình ảnh trên website thể hiện những sản phẩm hiện đang có sẵn. Để xem hình ảnh thực tế và biết rõ tình trạng của từng sản phẩm, vui lòng liên hệ Facebook trước khi đặt hàng.</p>' +
      '<p>Nếu cần tư vấn hoặc hỗ trợ, hãy nhắn tin trực tiếp qua Facebook của cửa hàng.</p></div>' +
      '<a class="gr-ann__cta" href="' + esc(url) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '') + '>LIÊN HỆ FACEBOOK<span aria-hidden="true">' + (ext ? '↗' : '→') + '</span></a>';
    document.body.appendChild(el);
    function close() {
      document.removeEventListener('keydown', onKey);
      el.classList.remove('is-in'); el.classList.add('is-out');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 400);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    el.querySelector('.gr-ann__x').addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    el.querySelector('.gr-ann__cta').addEventListener('click', function () { setTimeout(close, 150); });
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('is-in'); }); });
  }
  function show() {
    if (shown) return; shown = true;
    try { sessionStorage.setItem(KEY, '1'); } catch (e) {}
    build();
  }
  /* bắt đầu đếm sau khi intro (nếu có) kết thúc */
  function start() {
    var t0 = Date.now();
    (function wait() {
      var intro = document.documentElement.classList.contains('gear-intro-on') || document.querySelector('.gi, [data-gear-intro]');
      if (intro && Date.now() - t0 < 15000) return setTimeout(wait, 400);
      setTimeout(show, DELAY);
    })();
  }
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
