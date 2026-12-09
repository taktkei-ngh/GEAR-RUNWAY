/* "Tại sao bạn nên chọn Runway Gaming?" – Step Stack bằng JS thuần (chuyển từ component StepStack của ReactHive).
   Các thẻ lần lượt trồi lên từ dưới màn hình, uốn như tờ giấy rồi mở phẳng, chồng thành xếp bài; có perspective,
   lò xo (độ nảy), nghiêng theo tốc độ cuộn và ánh sáng xanh quét trên mặt thẻ.
   Chỉ có MỘT vòng requestAnimationFrame và nó chỉ chạy khi section nằm trong khung nhìn.
   prefers-reduced-motion: vẫn chạy theo tay cuộn nhưng không tự trôi/nảy/nghiêng.
   Nội dung đọc từ <ol class="rgss__list"> trong HTML (cũng là bản dự phòng khi không có JS). */
(function () {
  var sec = document.querySelector('[data-rgss]');
  if (!sec) return;
  var mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  /* Máy bật "giảm chuyển động": vẫn chạy hiệu ứng nhưng chỉ theo tay cuộn (không tự trôi, không nảy, không nghiêng). */

  var pane = sec.querySelector('.rgss__pane');
  var deck = sec.querySelector('[data-deck]');
  var band = sec.querySelector('[data-band]');
  var items = [].slice.call(sec.querySelectorAll('.rgss__item'));
  if (!pane || !deck || !items.length) return;

  // Mobile/touch uses a lightweight scroll-linked stack: no sliced-card mesh or idle animation.
  var lite = window.matchMedia && matchMedia('(max-width: 767px), (pointer: coarse)').matches;
  var SEG = lite ? 1 : 16;
  var ASPECT = 1.18;      // chiều cao thẻ / chiều rộng
  var CURL = lite ? 0 : 110;
  var calm = mq.matches;
  var BOUNCE = (calm || lite) ? 0 : 0.5;       // độ nảy của lò xo: 0 không nảy, 1 nảy mạnh
  var n = items.length;

  function clamp(v, a, b) { a = a === undefined ? 0 : a; b = b === undefined ? 1 : b; return Math.min(b, Math.max(a, v)); }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /* ---- dựng DOM ---- */
  var unitText = esc(sec.getAttribute('data-marquee') || '');
  if (band) {
    var u = '';
    for (var q = 0; q < 5; q++) u += '<span' + (q === 0 ? ' data-unit' : '') + '>' + unitText + '<i></i></span>';
    band.innerHTML = u;
  }

  function cardHTML(i) {
    var it = items[i];
    var bars = '';
    for (var j = 0; j < n; j++) bars += '<i' + (j <= i ? ' class="on"' : '') + '></i>';
    return '<div class="rgss__card rgss__card--plain"><div class="rgss__in"><span class="rgss__num">' + String(i + 1).padStart(2, '0') + '</span>' +
      '<span class="rgss__kick">' + esc(it.getAttribute('data-kicker') || '') + '</span>' +
      '<span class="rgss__ct">' + esc(it.getAttribute('data-title') || '') + '</span>' +
      '<span class="rgss__cd">' + esc(it.getAttribute('data-desc') || '') + '</span>' +
      '<span class="rgss__bars">' + bars + '</span></div></div>';
  }
  function face(html) {
    return '<div class="rgss__f0">' + html + '</div><div class="rgss__f1">' + html + '</div><span class="rgss__sh"></span><span class="rgss__dm"></span>';
  }
  function pct(v) { return 'calc(' + (v * 100).toFixed(3) + '% - 1px)'; }
  function strip(k, html) {
    var top = 1 - (k + 1) / SEG, bottom = k / SEG;
    return '<div class="rgss__s" style="bottom:' + (k === 0 ? '0' : '100%') + ';height:' + (k === 0 ? (100 / SEG) + '%' : '100%') +
      (k === 0 ? '' : ';transform:rotateX(calc(var(--c) * 1deg))') + '">' +
      '<div class="rgss__clip" style="top:' + (-(SEG - 1 - k) * 100) + '%;height:' + (SEG * 100) + '%;clip-path:inset(' + pct(top) + ' 0 ' + pct(bottom) + ' 0)">' + face(html) + '</div>' +
      (k + 1 < SEG ? strip(k + 1, html) : '') + '</div>';
  }
  var markup = '';
  for (var i = 0; i < n; i++) {
    var html = cardHTML(i);
    markup += '<div class="rgss__step" data-step><div class="rgss__stack">' + strip(0, html) + '</div><div class="rgss__flat">' + face(html) + '</div></div>';
  }
  deck.innerHTML = markup;
  sec.classList.add('is-stack');

  var els = [].slice.call(deck.querySelectorAll('[data-step]'));
  var unit = band ? band.querySelector('[data-unit]') : null;

  /* Trên desktop trang cuộn trong .page-wrapper (không phải window) và khung này thấp hơn màn hình một chút
     (thanh trên cùng), nên chiều cao "một màn hình" lấy theo khung cuộn thật. */
  var scroller = null;
  (function () {
    for (var p = sec.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      var oy = getComputedStyle(p).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) { scroller = p; break; }
    }
  })();

  /* ---- trạng thái ---- */
  var spring = els.map(function () { return { x: 0, v: 0 }; });
  var lean = { x: 0, v: 0 };
  var raf = 0, running = false, visible = false, dead = false;
  var then = performance.now(), clock = 0, P = -1, lastP = 0;
  var W = 0, H = 0, size = { w: 0, h: 0 }, unitW = 1;

  function layout() {
    if (scroller) sec.style.setProperty('--rgss-vh', scroller.clientHeight + 'px');
    W = pane.clientWidth; H = pane.clientHeight;
    var base = W < 640 ? W * 0.78 : W < 1100 ? W * 0.4 : W * 0.24;
    var w = Math.min(base, 360, (H * 0.56) / ASPECT);
    size = { w: w, h: w * ASPECT };
    els.forEach(function (el) {
      el.style.width = w + 'px';
      el.style.height = size.h + 'px';
      el.style.margin = (-size.h / 2) + 'px 0 0 ' + (-w / 2) + 'px';
    });
    unitW = (unit && unit.offsetWidth) || 1;
    deck.style.perspective = Math.max(800, W * 0.9) + 'px';
  }

  function frame(now) {
    if (dead) return;
    var dt = Math.min(0.05, (now - then) / 1000);
    then = now;
    if (!calm && !lite) clock += dt;

    var rect = sec.getBoundingClientRect();
    var off = scroller ? scroller.getBoundingClientRect().top : 0;
    var target = clamp(-(rect.top - off) / Math.max(1, rect.height - H));
    P = lite ? target : (P < 0 ? target : P + (target - P) * (1 - Math.exp(-dt * 6)));
    pane.style.setProperty('--p', P.toFixed(4));
    var speed = (P - lastP) / Math.max(dt, 1e-3);
    lastP = P;

    /* mỗi thẻ trồi lên trong khung cuộn của nó rồi giữ lại cho bạn đọc; thẻ cuối nằm lại trên xếp bài */
    var FIRST = 0.07, LAST = 0.9;
    var GAP = n > 1 ? (LAST - FIRST) / n : LAST - FIRST;
    var RISE = Math.min(0.1, GAP * 0.7);

    var k = 110, c = 2 * Math.sqrt(k) * (1 - BOUNCE * 0.55);
    var sub = lite ? 0 : Math.max(1, Math.ceil(dt / 0.008));
    var h, q, s;
    for (var i = 0; i < n; i++) {
      var goal = clamp((P - FIRST - i * GAP) / RISE);
      s = spring[i];
      if (lite) { s.x = goal; s.v = 0; }
      else { for (q = 0; q < sub; q++) { h = dt / sub; s.v += (k * (goal - s.x) - c * s.v) * h; s.x += s.v * h; } }
    }
    var leanGoal = (calm || lite) ? 0 : clamp(speed * 26, -1, 1);
    if (lite) { lean.x = 0; lean.v = 0; }
    else { for (q = 0; q < sub; q++) { h = dt / sub; lean.v += (40 * (leanGoal - lean.x) - 2 * Math.sqrt(40) * 0.7 * lean.v) * h; lean.x += lean.v * h; } }

    for (i = 0; i < n; i++) {
      var el = els[i];
      var x = clamp(spring[i].x, -0.1, 1.15);
      var up = clamp(x);
      if (x <= 0.001) { el.style.visibility = 'hidden'; continue; }
      el.style.visibility = 'visible';
      var over = 0;
      for (var j = i + 1; j < n; j++) over += clamp(spring[j].x);
      var back = over;
      var rest = up * (1 - Math.min(1, back));       // thẻ trên cùng bồng bềnh, thẻ bên dưới đứng yên

      var sway = lite ? 0 : Math.sin(clock * 0.8 + i * 1.7);
      var y = (1 - x) * (H / 2 + size.h * 0.95) - back * size.h * 0.075 + sway * 3 * rest;
      var z = lite ? 0 : Math.sin(Math.PI * up) * 60;
      var rx = lite ? 0 : 12 * (1 - up) + lean.x * 8 * up;
      var rz = lite ? 0 : (i % 2 ? 1 : -1) * 7 * Math.pow(1 - up, 1.5) + Math.sin(clock * 0.6 + i * 1.3) * 0.8 * rest;
      var scale = lite ? 1 - back * 0.025 : 1 - back * 0.05;
      el.style.transform = 'translate3d(0,' + y.toFixed(1) + 'px,' + z.toFixed(1) + 'px) rotateX(' + rx.toFixed(2) + 'deg) rotateZ(' + rz.toFixed(2) + 'deg) scale(' + scale.toFixed(4) + ')';

      var bend = lite ? 0 : CURL * Math.pow(1 - up, 1.4);        // uốn như tờ giấy ra khỏi khe, mở phẳng khi đáp xuống
      el.style.setProperty('--c', (bend / (SEG - 1)).toFixed(3));
      var flat = bend < 0.3;                          // phẳng thì dùng một mặt duy nhất, không lộ đường nối
      el.children[0].style.visibility = flat ? 'hidden' : 'visible';
      el.children[1].style.visibility = flat ? 'visible' : 'hidden';
      el.style.setProperty('--sh', Math.min(0.5, bend / 170).toFixed(3));
      el.style.setProperty('--dim', Math.min(0.38, back * 0.1).toFixed(3));
      el.style.setProperty('--fill', (1 - smooth(clamp((x - 0.45) / 0.5))).toFixed(3));   // ánh sáng xanh rút dần từ dưới lên
    }

    if (band) {
      var bx = -(((P * W * 2.4 + clock * 24) % unitW) + unitW);
      band.style.transform = 'translate3d(' + bx.toFixed(1) + 'px,0,0)';
    }

    // On touch devices render once per scroll event instead of running an idle animation loop.
    if (lite) running = false;
    else if (visible) raf = requestAnimationFrame(frame); else running = false;
  }

  function wake() {
    if (running || !visible || dead) return;
    running = true;
    then = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /* chỉ chạy khi section trong (hoặc gần) khung nhìn; rời đi thì vòng lặp tự dừng */
  var io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(function (e) { visible = e[0].isIntersecting; wake(); }, { rootMargin: '100px' });
    io.observe(sec);
  } else { visible = true; }

  layout();
  if (lite) {
    var scrollTarget = scroller || window;
    scrollTarget.addEventListener('scroll', wake, { passive: true });
    if (scroller) window.addEventListener('scroll', wake, { passive: true });
  }
  var ro = ('ResizeObserver' in window) ? new ResizeObserver(function () { layout(); wake(); }) : null;
  if (ro) { ro.observe(pane); if (scroller) ro.observe(scroller); }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { layout(); wake(); });
  wake();

  if (mq.addEventListener) mq.addEventListener('change', function () { calm = mq.matches; BOUNCE = calm ? 0 : 0.5; });
})();
