/* Opening sequence: logo hiện dần theo đường kẻ cam, rồi màn hình tách đôi để lộ Hero (xem intro.css).
   Thời lượng mục tiêu ~2.7 giây. Không chặn tương tác: lớp phủ chỉ chặn trong lúc intro chạy và bỏ qua được (nút Bỏ qua / Esc / Enter).
   gearAfterIntro(cb) (định nghĩa ở <head>) cho các hiệu ứng khác của trang chủ, ví dụ bàn phím trên giá thả xuống, chờ đến lúc Hero lộ ra. */
(function () {
  var root = document.documentElement, el = document.getElementById('gearIntro');
  function release() { window.__giRevealed = true; var q = window.__giQ || []; window.__giQ = []; q.forEach(function (f) { try { f(); } catch (e) {} }); }
  if (!el) { release(); return; }
  if (!root.classList.contains('gear-intro-on')) { el.parentNode.removeChild(el); root.classList.remove('gi-hold'); release(); return; }
  var reduce = false; /* intro luôn chạy đủ chuyển động (có nút Bỏ qua) */
  var MIN = reduce ? 600 : 1900, MAX = 3600, t0 = performance.now(), loaded = document.readyState === 'complete', done = false;
  addEventListener('load', function () { loaded = true; });
  function finish(fast) {
    if (done) return; done = true;
    try { sessionStorage.setItem('gearIntroSeen', '1'); } catch (e) { /* chế độ riêng tư */ }
    el.classList.add('is-split');                                     /* tách đôi + ngừng nhận chuột */
    root.classList.remove('gi-hold'); root.classList.add('gi-play');  /* Hero bắt đầu chuỗi chuyển động */
    var dur = reduce ? 450 : fast ? 600 : 950;
    if (fast && !reduce) el.querySelectorAll('.gi-half').forEach(function (h) { h.style.transitionDuration = '.55s'; });
    setTimeout(function () { root.classList.remove('gear-intro-on'); if (el.parentNode) el.parentNode.removeChild(el); }, dur);
    setTimeout(release, reduce ? 0 : 750);                            /* bàn phím trên giá thả xuống sau khi chữ đã vào */
    setTimeout(function () { root.classList.remove('gi-play'); }, 3600);
  }
  (function wait() {
    var t = performance.now() - t0;
    if (t >= MIN && (loaded || t >= MAX)) finish(); else setTimeout(wait, 60);
  })();
  setTimeout(function () { finish(); }, 5500);
  var skip = el.querySelector('.gi-skip'); if (skip) skip.addEventListener('click', function () { finish(true); });
  addEventListener('keydown', function (e) { if (e.key === 'Escape' || e.key === 'Enter') finish(true); });
})();
