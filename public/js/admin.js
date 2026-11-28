(function () {
  'use strict';
  // صفوف التوافر الأسبوعي
  var rows = document.getElementById('avail-rows');
  var tpl = document.getElementById('avail-template');
  var add = document.getElementById('avail-add');
  if (rows && tpl && add) {
    add.addEventListener('click', function () { rows.appendChild(tpl.content.cloneNode(true)); });
    rows.addEventListener('click', function (e) {
      var b = e.target.closest('[data-remove-row]');
      if (b) b.closest('.avail-row').remove();
    });
  }
  // تحديث لوحة اليوم كل دقيقة (لترتيب الانتظار الفعلي) ما لم يكن المستخدم يكتب
  if (document.getElementById('auto-refresh')) {
    setInterval(function () {
      var a = document.activeElement;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return;
      if (document.querySelector('details[open]')) return;
      window.location.reload();
    }, 60000);
  }
})();
