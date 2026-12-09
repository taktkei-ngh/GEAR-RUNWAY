/* GEAR RUNWAY - hiệu ứng tương tác. Không thư viện. Tắt phần nặng trên cảm ứng; bật dạng dịu khi hệ điều hành chọn "giảm chuyển động". */
(function () {
  'use strict';
  var root = document.documentElement, mqR = matchMedia('(prefers-reduced-motion: reduce)'), calm = mqR.matches;
  var fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  mqR.addEventListener && mqR.addEventListener('change', function () { calm = mqR.matches; });
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------- 2. Chuyển trang: màn che trượt lên rồi mới rời trang; trang mới mở màn ra ---------- */
  var arrive = root.classList.contains('fx-arrive');
  function clearArrive() { root.classList.remove('fx-arrive'); try { sessionStorage.removeItem('fxLeave'); } catch (e) {} }
  if (arrive) { setTimeout(clearArrive, 1300); }
  addEventListener('pageshow', function (e) { if (e.persisted) { clearArrive(); $$('.fx-curtain').forEach(function (c) { c.parentNode.removeChild(c); }); leaving = false; } });
  var leaving = false;
  function sameDoc(u) { return u.origin === location.origin && u.pathname === location.pathname && u.search === location.search; }
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || leaving) return;
    var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    var href = a.getAttribute('href'); if (!href || href.charAt(0) === '#' || /^(mailto|tel|javascript|sms|zalo):/i.test(href)) return;
    if ((a.target && a.target !== '_self') || a.hasAttribute('download') || a.getAttribute('rel') === 'external' || a.hasAttribute('on:click') || a.hasAttribute('data-no-fx')) return;
    var u; try { u = new URL(a.href, location.href); } catch (er) { return; }
    if (u.protocol !== location.protocol || u.origin !== location.origin || sameDoc(u)) return;
    e.preventDefault(); leaving = true;
    var c = document.createElement('div'); c.className = 'fx-curtain'; c.setAttribute('aria-hidden', 'true'); document.body.appendChild(c);
    void c.offsetWidth; c.classList.add('is-in');
    var go = function () { try { sessionStorage.setItem('fxLeave', String(Date.now())); } catch (er) {} location.href = u.href; };
    setTimeout(go, calm ? 260 : 620);
  });

  /* ---------- 1. Thẻ sản phẩm nghiêng 3D theo chuột ---------- */
  if (fine && !calm) {
    root.classList.add('fx-tilt-on');
    var cur = null;
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      var g = e.target.closest && e.target.closest('.product-card .card-gallery');
      if (cur && cur !== g) { cur.classList.remove('is-tilting'); cur.style.removeProperty('--fx-rx'); cur.style.removeProperty('--fx-ry'); cur.style.removeProperty('--fx-s'); cur = null; }
      if (!g) return; cur = g;
      var r = g.getBoundingClientRect(), px = clamp((e.clientX - r.left) / r.width, 0, 1), py = clamp((e.clientY - r.top) / r.height, 0, 1);
      g.classList.add('is-tilting');
      g.style.setProperty('--fx-ry', ((px - .5) * 12).toFixed(2) + 'deg'); g.style.setProperty('--fx-rx', ((.5 - py) * 10).toFixed(2) + 'deg'); g.style.setProperty('--fx-s', '1.025');
      g.style.setProperty('--fx-gx', (px * 100).toFixed(1) + '%'); g.style.setProperty('--fx-gy', (py * 100).toFixed(1) + '%');
    }, { passive: true });
    document.addEventListener('pointerleave', function () { if (cur) { cur.classList.remove('is-tilting'); cur.style.removeProperty('--fx-rx'); cur.style.removeProperty('--fx-ry'); cur.style.removeProperty('--fx-s'); cur = null; } }, true);
  }

  /* ---------- 5. Nút hút con trỏ + mũi tên cam ---------- */
  var BTN = '.gear-open__btn, .gear-btn, .gk2-btn, .add-to-cart-button, .gr-ann__cta';
  $$('.gear-btn, .gk2-btn').forEach(function (b) { if (!b.querySelector('i, svg')) b.classList.add('fx-arrow'); });
  if (fine && !calm) {
    document.addEventListener('pointermove', function (e) {
      var b = e.target.closest && e.target.closest(BTN); if (!b) return;
      if (!b.classList.contains('fx-mag')) b.classList.add('fx-mag');
      var r = b.getBoundingClientRect();
      b.classList.add('is-mag');
      b.style.setProperty('--fx-mx', (clamp((e.clientX - (r.left + r.width / 2)) * .22, -9, 9)).toFixed(1) + 'px');
      b.style.setProperty('--fx-my', (clamp((e.clientY - (r.top + r.height / 2)) * .3, -6, 6)).toFixed(1) + 'px');
    }, { passive: true });
    document.addEventListener('pointerout', function (e) {
      var b = e.target.closest && e.target.closest(BTN); if (!b || b.contains(e.relatedTarget)) return;
      b.classList.remove('is-mag'); b.style.setProperty('--fx-mx', '0px'); b.style.setProperty('--fx-my', '0px');
    }, true);
  }

  /* ---------- 7. Con trỏ tuỳ chỉnh ---------- */
  if (fine) {
    var ring = document.createElement('div'), dot = document.createElement('div');
    ring.className = 'fx-cur'; ring.innerHTML = '<i></i><b>Xem</b>'; dot.className = 'fx-cur-dot'; ring.setAttribute('aria-hidden', 'true'); dot.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ring); document.body.appendChild(dot);
    var tx = -100, ty = -100, rx = -100, ry = -100, seen = false, raf = 0;
    function loop() {
      rx += (tx - rx) * (calm ? 1 : .2); ry += (ty - ry) * (calm ? 1 : .2);
      ring.style.transform = 'translate3d(' + rx.toFixed(1) + 'px,' + ry.toFixed(1) + 'px,0)'; dot.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0)';
      raf = (Math.abs(tx - rx) + Math.abs(ty - ry) > .1) ? requestAnimationFrame(loop) : 0;
    }
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      tx = e.clientX; ty = e.clientY;
      if (!seen) { seen = true; rx = tx; ry = ty; root.classList.add('fx-cur-on'); }
      if (!raf) raf = requestAnimationFrame(loop);
      var t = e.target, view = t.closest && t.closest('.product-card, [data-fx-view]'),
          link = !view && t.closest && t.closest('a[href], button, [role="button"], summary, label, select'),
          txt = t.closest && t.closest('input, textarea, [contenteditable="true"]');
      ring.classList.toggle('is-view', !!view); ring.classList.toggle('is-link', !!link); ring.classList.toggle('is-text', !!txt);
      dot.classList.toggle('is-hide', !!view);
    }, { passive: true });
    document.addEventListener('pointerdown', function () { ring.classList.add('is-down'); }, true);
    document.addEventListener('pointerup', function () { ring.classList.remove('is-down'); }, true);
    document.documentElement.addEventListener('mouseleave', function () { root.classList.remove('fx-cur-on'); seen = false; });
  }

  /* ---------- 4. Tiêu đề hiện theo từng dòng khi cuộn tới ---------- */
  var HSEL = '#MainContent h1, #MainContent h2, main h1, main h2', SKIP = '.gear-open, .rgss, #gearIntro, .visually-hidden, .theme-drawer__title, dialog, [role="dialog"], .gr-ann, .fx-no';
  var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (es) {
    es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
  }, { threshold: .25, rootMargin: '0px 0px -6% 0px' }) : null;
  var split = [];
  function build(h) {
    var text = h.__fxText; h.textContent = '';
    var words = text.split(/\s+/), spans = words.map(function (w) { var s = document.createElement('span'); s.style.display = 'inline'; s.textContent = w + ' '; h.appendChild(s); return s; });
    var lines = [], top = null;
    spans.forEach(function (s, i) { var t = s.offsetTop; if (top === null || Math.abs(t - top) > 4) { lines.push([]); top = t; } lines[lines.length - 1].push(words[i]); });
    h.textContent = '';
    lines.forEach(function (ws, i) { var l = document.createElement('span'), s = document.createElement('span'); l.className = 'fx-l'; l.setAttribute('aria-hidden', 'true'); s.textContent = ws.join(' ') + ' '; s.style.setProperty('--i', i); l.appendChild(s); h.appendChild(l); });
    h.classList.add('fx-h'); h.setAttribute('aria-label', text);
  }
  function init() {
    if (!io) return;
    $$(HSEL).forEach(function (h) {
      if (h.__fxText || h.closest(SKIP) || h.children.length || !h.textContent.trim()) return;
      if (h.getBoundingClientRect().top < innerHeight * .92) return;           /* đã nằm trong màn hình đầu: giữ nguyên, tránh nháy */
      h.__fxText = h.textContent.replace(/\s+/g, ' ').trim(); build(h); split.push(h); io.observe(h);
    });
  }
  var rz, lastW = innerWidth;
  addEventListener('resize', function () {
    clearTimeout(rz); rz = setTimeout(function () {
      if (innerWidth === lastW) return; lastW = innerWidth;
      split.forEach(function (h) { var on = h.classList.contains('is-in'); h.classList.remove('fx-h', 'is-in'); build(h); if (on) { h.classList.add('is-in'); } });
    }, 250);
  });
  function start() { (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(function () { setTimeout(init, 60); }); }
  if (document.readyState === 'complete') start(); else addEventListener('load', start);

  /* ---------- Vệt sáng trắng siêu nhẹ lướt qua sản phẩm ---------- */
  function sheen(g) { g.classList.remove('fx-sheen'); void g.offsetWidth; g.classList.add('fx-sheen'); }
  if (fine) {
    document.addEventListener('pointerover', function (e) {
      var g = e.target.closest && e.target.closest('.product-card .card-gallery'); if (!g || g.contains(e.relatedTarget)) return;
      if (g.__fxT && Date.now() - g.__fxT < 1300) return; g.__fxT = Date.now(); sheen(g);
    });
  } else if ('IntersectionObserver' in window) {
    var sio = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { sheen(en.target); sio.unobserve(en.target); } }); }, { threshold: .6 });
    var watch = function () { $$('.product-card .card-gallery').forEach(function (g) { if (!g.__fxS) { g.__fxS = 1; sio.observe(g); } }); };
    watch(); addEventListener('load', watch); setTimeout(watch, 1500);
  }

  /* vệt sáng cho bàn phím footer: lướt khi cuộn tới và khi rê chuột */
  (function () {
    var st = document.querySelector('[data-gk-hero]'), kb = document.querySelector('[data-gk-kb]'); if (!st || !kb) return;
    var last = 0; function go() { if (Date.now() - last < 2000) return; last = Date.now(); kb.classList.remove('fx-sheen'); void kb.offsetWidth; kb.classList.add('fx-sheen'); }
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) setTimeout(go, 350); }); }, { threshold: .3 }).observe(kb);
    if (fine) st.addEventListener('pointerenter', go);
  })();
})();
