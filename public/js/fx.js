// تأثيرات الواجهة العامة بأسلوب التجربة الافتتاحية (/intro):
// غبار ذهبي في الخلفية يطير نحو الزائر ويتسارع مع التمرير كأنه نفق،
// والعناوين والبطاقات والميزات تدخل من العمق عند ظهورها على الشاشة.
// يُحمَّل في <head> دون defer حتى تُضاف الفئة fx قبل أول رسم فلا يظهر وميض.
(function () {
  'use strict';
  var root = document.documentElement;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce && 'IntersectionObserver' in window) root.classList.add('fx');

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  // ---------- الدخول من العمق ----------
  function reveal() {
    if (!root.classList.contains('fx')) return;
    var els = document.querySelectorAll('[data-fx]');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
    els.forEach(function (el) { io.observe(el); });
    // احتياط: لا يبقى أي محتوى مخفيًا مهما حدث
    setTimeout(function () { els.forEach(function (el) { el.classList.add('in'); }); }, 6000);
  }

  // ---------- الغبار الذهبي ----------
  function dust() {
    var c = document.getElementById('dust');
    if (!c || !c.getContext) return;
    var g = c.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = 0, h = 0;
    var N = innerWidth < 700 ? 150 : 240;
    var stars = [];
    var GOLD = '205,176,122', CREAM = '243,234,214';

    function spawn(s, anyDepth) {
      s.x = Math.random() * 2 - 1;
      s.y = Math.random() * 2 - 1;
      s.z = anyDepth ? 0.08 + Math.random() * 0.92 : 1;
      s.r = Math.random();
      s.col = Math.random() < 0.6 ? GOLD : CREAM;
      return s;
    }
    for (var i = 0; i < N; i++) stars.push(spawn({}, true));

    function resize() {
      w = c.clientWidth;
      h = c.clientHeight;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    addEventListener('resize', resize);

    var BASE = 0.0011;
    var speed = BASE;
    var lastY = scrollY;
    var k = 0;

    function project(s, z) {
      return { x: w / 2 + (s.x / z) * k, y: h / 2 + (s.y / z) * k };
    }

    function draw(step) {
      g.clearRect(0, 0, w, h);
      k = Math.max(w, h) * 0.42;
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        s.z -= step;
        if (s.z <= 0.06) spawn(s, false);
        var p = project(s, s.z);
        if (p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) {
          spawn(s, false);
          continue;
        }
        var near = 1 - s.z;
        var a = Math.min(1, near * 1.2) * (0.45 + s.r * 0.55);
        var size = 0.5 + near * near * (1.8 + s.r * 1.6);
        // عند التمرير السريع تتحول النقاط إلى خطوط كأنها نفق
        var trail = Math.min(0.12, step * 9);
        if (trail > 0.012) {
          var q = project(s, Math.min(1.2, s.z + trail));
          g.strokeStyle = 'rgba(' + s.col + ',' + (a * 0.8).toFixed(3) + ')';
          g.lineWidth = size;
          g.beginPath();
          g.moveTo(q.x, q.y);
          g.lineTo(p.x, p.y);
          g.stroke();
        } else {
          g.fillStyle = 'rgba(' + s.col + ',' + a.toFixed(3) + ')';
          g.beginPath();
          g.arc(p.x, p.y, size, 0, 6.2832);
          g.fill();
        }
      }
    }

    if (reduce) {
      draw(0);
      addEventListener('resize', function () { draw(0); });
      return;
    }
    var running = true;
    document.addEventListener('visibilitychange', function () {
      running = !document.hidden;
      if (running) requestAnimationFrame(loop);
    });
    function loop() {
      if (!running) return;
      var y = scrollY;
      var v = Math.abs(y - lastY);
      lastY = y;
      var target = BASE + Math.min(v * 0.00016, 0.016);
      speed += (target - speed) * (target > speed ? 0.25 : 0.06);
      draw(speed);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  ready(function () {
    reveal();
    dust();
  });
})();
