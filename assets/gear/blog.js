/* Blog: thanh tiến độ đọc + đánh dấu mục đang đọc trong mục lục. */
(function () {
  var bar = document.querySelector('.bl-bar i'), body = document.querySelector('.bl-body');
  var links = [].slice.call(document.querySelectorAll('.bl-toc a'));
  if (!bar || !body) return;
  var secs = links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
  var t = false;
  function f() {
    t = false;
    var r = body.getBoundingClientRect(), vh = innerHeight;
    var p = Math.min(1, Math.max(0, (vh * 0.3 - r.top) / Math.max(1, r.height - vh * 0.3)));
    bar.style.transform = 'scaleX(' + p.toFixed(4) + ')';
    var cur = 0;
    secs.forEach(function (s, i) { if (s && s.getBoundingClientRect().top < vh * 0.35) cur = i; });
    links.forEach(function (a, i) { a.classList.toggle('is-cur', i === cur); });
  }
  function q() { if (!t) { t = true; requestAnimationFrame(f); } }
  document.addEventListener('scroll', q, { passive: true, capture: true }); addEventListener('resize', q); q();
})();
