(function () {
  'use strict';
  var node = document.getElementById('booking-state');
  if (!node) return;
  var st = JSON.parse(node.textContent);

  Array.prototype.forEach.call(document.querySelectorAll('[data-copy]'), function (b) {
    b.addEventListener('click', function () {
      var input = document.getElementById(b.getAttribute('data-copy'));
      input.select();
      var done = function () { b.textContent = 'تم النسخ'; setTimeout(function () { b.textContent = 'نسخ'; }, 2000); };
      if (navigator.clipboard) navigator.clipboard.writeText(input.value).then(done, function () { document.execCommand('copy'); done(); });
      else { document.execCommand('copy'); done(); }
    });
  });

  // أسماء الملفات المختارة بالعربية
  Array.prototype.forEach.call(document.querySelectorAll('.file-native'), function (inp) {
    inp.addEventListener('change', function () {
      var out = inp.parentNode.querySelector('[data-file-names]');
      if (!out) return;
      var n = inp.files.length;
      out.textContent = !n ? 'لم يتم اختيار ملفات' : n === 1 ? inp.files[0].name : n + ' ملفات: ' + Array.prototype.map.call(inp.files, function (f) { return f.name; }).join('، ');
    });
  });

  // تحديث تلقائي للحالة الفعلية (التحقق من الدفع، ترتيب الانتظار) دون إعادة تحميل إذا لم يتغير شيء
  if (!st.poll) return;
  var interval = st.poll;
  function typing() {
    var a = document.activeElement;
    return a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT') && a.type !== 'button';
  }
  function check() {
    fetch('/api/b/' + encodeURIComponent(st.token) + '/state', { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.version && d.version !== st.version && !typing()) {
          var url = new URL(window.location.href);
          url.searchParams.delete('from');
          window.location.replace(url.toString());
          return;
        }
        if (d.poll) setTimeout(check, d.poll);
      })
      .catch(function () { setTimeout(check, interval * 2); });
  }
  setTimeout(check, interval);
})();
