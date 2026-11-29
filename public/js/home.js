(function () {
  'use strict';
  var cfg = JSON.parse(document.getElementById('app-config').textContent);
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var book = $('#book');
  var freeForm = $('#free-form');
  var paidForm = $('#paid-form');

  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function show(node, on) { if (node) node.hidden = !on; }
  function setError(box, msg) { box.textContent = msg || ''; show(box, !!msg); if (msg) box.scrollIntoView({ block: 'center' }); }
  function api(url, opts) {
    return fetch(url, Object.assign({ headers: { Accept: 'application/json' }, credentials: 'same-origin' }, opts || {})).then(function (r) {
      return r.json().catch(function () { return { error: 'تعذّر الاتصال بالخادم' }; }).then(function (data) {
        data._status = r.status;
        return data;
      });
    }, function () { return { error: 'تعذّر الاتصال بالخادم. تحقق من الاتصال بالإنترنت وحاول مجددًا.' }; });
  }

  // ---------- فتح النماذج ----------
  function openForm(kind) {
    show(book, true);
    show(freeForm, kind === 'free');
    show(paidForm, kind === 'paid');
    var f = kind === 'free' ? freeForm : paidForm;
    if (!f) return;
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (kind === 'free') loadFreeDays();
  }
  $$('[data-open]').forEach(function (b) { b.addEventListener('click', function () { openForm(b.getAttribute('data-open')); }); });
  $$('[data-back]').forEach(function (b) {
    b.addEventListener('click', function () { show(book, false); $('#choose').scrollIntoView({ behavior: 'smooth' }); });
  });
  $$('[data-open-policy]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var d = document.getElementById(a.getAttribute('data-open-policy'));
      if (!d) return;
      var det = d.closest('details');
      if (det) det.open = true;
      d.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  // ---------- عداد الوصف ----------
  $$('[data-counter-for]').forEach(function (c) {
    var ta = document.getElementById(c.getAttribute('data-counter-for'));
    function upd() {
      var n = ta.value.trim().length;
      c.textContent = n < 20 ? (n + ' / 20 حرفًا على الأقل') : (n + ' حرفًا');
      c.classList.toggle('ok', n >= 20);
    }
    ta.addEventListener('input', upd); upd();
  });

  // ---------- التحقق من الحقول ----------
  function normPhone(v) {
    v = String(v || '').replace(/[٠-٩]/g, function (d) { return d.charCodeAt(0) - 0x0660; })
      .replace(/[۰-۹]/g, function (d) { return d.charCodeAt(0) - 0x06f0; }).replace(/[\s\-()]/g, '');
    if (v.charAt(0) === '+') v = v.slice(1);
    if (v.indexOf('00') === 0) v = v.slice(2);
    return /^9665\d{8}$/.test(v) || /^05\d{8}$/.test(v) || /^5\d{8}$/.test(v);
  }
  function fieldError(input, msg) {
    var f = input.closest('.field');
    if (!f) return;
    var e = f.querySelector('.field-error');
    if (!e) { e = el('p', { class: 'field-error' }); f.appendChild(e); }
    e.textContent = msg || '';
    show(e, !!msg);
    f.classList.toggle('invalid', !!msg);
  }
  function validateClient(form) {
    var first = null;
    function check(input, msg) { fieldError(input, msg); if (msg && !first) first = input; }
    var name = form.elements.name, phone = form.elements.phone, cat = form.elements.category, desc = form.elements.description;
    check(name, name.value.trim().length < 2 ? 'اكتب الاسم' : '');
    check(phone, !normPhone(phone.value) ? 'اكتب رقم جوال سعودي صحيح مثل 05XXXXXXXX' : '');
    if (form.elements.email) {
      var em = form.elements.email.value.trim();
      check(form.elements.email, em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) ? 'البريد الإلكتروني غير صحيح' : '');
    }
    check(cat, !cat.value ? 'اختر تصنيف الموضوع' : '');
    check(desc, desc.value.trim().length < 20 ? 'اكتب وصفًا لا يقل عن 20 حرفًا' : '');
    var files = form.elements.files.files;
    var fe = '';
    if (files.length > 5) fe = 'الحد الأقصى 5 ملفات';
    for (var i = 0; i < files.length; i++) if (files[i].size > 10 * 1024 * 1024) fe = 'حجم الملف ' + files[i].name + ' يتجاوز 10 ميجابايت';
    check(form.elements.files, fe);
    if (first) first.focus();
    return !first;
  }

  // =================== الاستشارة المجانية ===================
  var free = { days: null, date: null, period: null, waitlist: false };
  var fDays = $('#f-days'), fFull = $('#f-full'), fSummary = $('#f-summary'), fSubmit = $('#f-submit');

  function loadFreeDays() {
    return api('/api/free/days').then(function (d) {
      if (d.error) { fDays.textContent = d.error; return; }
      free.days = d.days;
      fDays.textContent = '';
      if (!d.days.length) {
        fDays.appendChild(el('p', { class: 'muted', text: 'لا توجد فترات متاحة خلال الأيام القادمة حاليًا.' }));
        return;
      }
      d.days.forEach(function (day) {
        var anyOpen = day.periods.some(function (p) { return p.bookable; });
        var b = el('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', 'data-date': day.date },
          [el('strong', { text: day.dayLabel }), el('span', { text: day.shortLabel + (anyOpen ? '' : ' — مكتمل') })]);
        b.addEventListener('click', function () { selectDay(day.date); });
        fDays.appendChild(b);
      });
      var keep = free.date && d.days.some(function (x) { return x.date === free.date; });
      selectDay(keep ? free.date : (d.days.find(function (x) { return x.periods.some(function (p) { return p.bookable; }); }) || d.days[0]).date, keep ? free.period : null);
    });
  }
  function dayObj(date) { return (free.days || []).find(function (d) { return d.date === date; }); }
  function periodObj(date, period) { var d = dayObj(date); return d && d.periods.find(function (p) { return p.period === period; }); }

  function selectDay(date, keepPeriod) {
    free.date = date;
    $$('.chip', fDays).forEach(function (c) { c.setAttribute('aria-pressed', String(c.getAttribute('data-date') === date)); });
    var day = dayObj(date);
    $$('.period-btn', freeForm).forEach(function (btn) {
      var p = day.periods.find(function (x) { return x.period === btn.getAttribute('data-period'); });
      $('[data-window]', btn).textContent = p.window;
      var note = '';
      if (!p.bookable) note = p.reason === 'full' ? 'مكتملة' : p.reason === 'ended' ? 'انتهت' : 'غير متاحة';
      $('[data-note]', btn).textContent = note;
      btn.classList.toggle('full', p.reason === 'full');
      btn.disabled = !p.bookable && p.reason !== 'full';
      btn.setAttribute('aria-pressed', 'false');
    });
    free.period = null;
    if (keepPeriod) selectPeriod(keepPeriod);
    else {
      var firstOk = day.periods.find(function (p) { return p.bookable; });
      if (firstOk) selectPeriod(firstOk.period); else renderFreeState();
    }
  }
  function selectPeriod(period) {
    free.period = period;
    free.waitlist = false;
    $$('.period-btn', freeForm).forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-period') === period)); });
    renderFreeState();
  }
  $$('.period-btn', freeForm).forEach(function (b) {
    b.addEventListener('click', function () { selectPeriod(b.getAttribute('data-period')); });
  });

  function renderFreeState() {
    var p = free.period && periodObj(free.date, free.period);
    fFull.textContent = '';
    show(fFull, false);
    show(fSummary, false);
    fSubmit.textContent = 'تأكيد الحجز المجاني';
    fSubmit.disabled = !p;
    if (!p) return;
    if (p.bookable) {
      fSummary.textContent = '';
      fSummary.appendChild(el('p', {}, ['سيتصل بك المكتب يوم ', el('strong', { text: p.dateLabel }), ' خلال الفترة ', el('strong', { text: p.periodName + ' (' + p.window + ')' }), ' بتوقيت السعودية، بحسب ترتيب الحجوزات.']));
      show(fSummary, true);
      return;
    }
    // الفترة ممتلئة: أقرب فترة متاحة + قائمة انتظار اختيارية
    var box = el('div', { class: 'alert alert-warn' });
    box.appendChild(el('p', { text: 'الفترة ' + p.periodName + ' يوم ' + p.dateLabel + ' مكتملة، ولا نقبل حجوزات مؤكدة تتجاوز قدرة المكتب.' }));
    if (p.nearest) {
      var nb = el('button', { type: 'button', class: 'btn btn-primary btn-sm' }, ['احجز أقرب فترة متاحة: ' + p.nearest.dayLabel + ' ' + p.nearest.periodLabel + ' (' + p.nearest.window + ')']);
      nb.addEventListener('click', function () {
        selectDay(p.nearest.date, p.nearest.period);
        fSummary.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      box.appendChild(el('p', {}, [nb]));
    } else {
      box.appendChild(el('p', { text: 'لا توجد فترة أخرى متاحة خلال الأيام القادمة حاليًا.' }));
    }
    if (p.waitlistAllowed) {
      var lbl = el('label', { class: 'consent' });
      var cb = el('input', { type: 'checkbox' });
      cb.addEventListener('change', function () {
        free.waitlist = cb.checked;
        fSubmit.disabled = !cb.checked;
        fSubmit.textContent = cb.checked ? 'الانضمام لقائمة الانتظار' : 'تأكيد الحجز المجاني';
      });
      lbl.appendChild(cb);
      lbl.appendChild(el('span', { text: 'أرغب في الانضمام إلى قائمة انتظار هذه الفترة. أعلم أن الانضمام لا يعني تأكيد الاتصال في الفترة الممتلئة، وأنه يُنقل إلى الحجوزات المؤكدة تلقائيًا فقط إذا توفّر مقعد فعلي.' }));
      box.appendChild(lbl);
    }
    fFull.appendChild(box);
    show(fFull, true);
    fSubmit.disabled = true;
  }

  if (freeForm) freeForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('#f-error');
    setError(err, '');
    if (!validateClient(freeForm)) return;
    if (!free.date || !free.period) return setError(err, 'اختر اليوم والفترة');
    if (!freeForm.querySelector('[data-f-consent]').checked) return setError(err, 'يلزم الموافقة على سياسة الخصوصية وشروط الخدمة');
    var fd = new FormData(freeForm);
    fd.set('date', free.date);
    fd.set('period', free.period);
    if (free.waitlist) fd.set('waitlist', '1');
    fSubmit.disabled = true;
    fSubmit.textContent = 'جارٍ التأكيد…';
    api('/api/free/book', { method: 'POST', body: fd }).then(function (d) {
      if (d.url) { window.location.href = d.url; return; }
      fSubmit.disabled = false;
      fSubmit.textContent = free.waitlist ? 'الانضمام لقائمة الانتظار' : 'تأكيد الحجز المجاني';
      setError(err, d.error || 'تعذّر إتمام الحجز');
      if (d.code === 'period_unavailable') loadFreeDays();
    });
  });

  // =================== الاستشارة الموسعة ===================
  if (!paidForm) return;
  var paid = { step: 1, mode: null, start: null, label: null, opinionDue: null, options: null };
  var steps = $$('#p-steps li');

  function goStep(n) {
    paid.step = n;
    $$('[data-step]', paidForm).forEach(function (s) { show(s, Number(s.getAttribute('data-step')) === n); });
    steps.forEach(function (li, i) {
      li.classList.toggle('done', i < n - 1);
      li.classList.toggle('current', i === n - 1);
    });
    paidForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (n === 2) loadPaidOptions();
    if (n === 3) renderReview();
    if (n === 4) renderHold();
  }
  $$('[data-next]', paidForm).forEach(function (b) {
    b.addEventListener('click', function () {
      var n = Number(b.getAttribute('data-next'));
      if (n === 2 && !validateClient(paidForm)) return;
      if (n === 3 && !paid.mode) return setError($('#p-error2'), 'اختر الموعد أولًا');
      if (n === 4 && !paidForm.querySelector('[data-p-consent]').checked) {
        var c = paidForm.querySelector('[data-p-consent]');
        c.closest('.consent').scrollIntoView({ block: 'center' });
        c.focus();
        return;
      }
      setError($('#p-error2'), '');
      goStep(n);
    });
  });
  $$('[data-prev]', paidForm).forEach(function (b) { b.addEventListener('click', function () { goStep(Number(b.getAttribute('data-prev'))); }); });

  function choose(mode, start, label, opinionDue) {
    paid.mode = mode; paid.start = start; paid.label = label; paid.opinionDue = opinionDue;
    $$('.choice', paidForm).forEach(function (c) { c.setAttribute('aria-pressed', String(c.getAttribute('data-mode') === (mode === 'pick' ? 'pick' : mode))); });
    setError($('#p-error2'), '');
  }

  function loadPaidOptions(message) {
    var box = $('#p-options');
    paid.mode = null;
    show($('#p-pick'), false);
    box.textContent = '';
    box.appendChild(el('p', { class: 'muted' }, [el('span', { class: 'spinner' }), ' جارٍ التحقق من المواعيد المتاحة فعليًا…']));
    api('/api/paid/options').then(function (d) {
      box.textContent = '';
      if (message) box.appendChild(el('div', { class: 'alert alert-warn', text: message }));
      if (d.error) { box.appendChild(el('div', { class: 'alert alert-error', text: d.error })); return; }
      paid.options = d;
      if (d.instant && d.instant.available) {
        var ib = el('button', { type: 'button', class: 'choice instant', 'data-mode': 'instant', 'aria-pressed': 'false' }, [
          el('strong', {}, ['استشر الآن', el('span', { class: 'pill', text: 'مختص متاح الآن' })]),
          el('span', { text: 'تبدأ الاستشارة فور تأكيد الدفع، ويظهر لك زر الدخول للمكالمة مباشرة.' }),
        ]);
        ib.addEventListener('click', function () { show($('#p-pick'), false); choose('instant', null, 'فورًا بعد تأكيد الدفع', d.instant.opinionDue); });
        box.appendChild(ib);
      }
      if (d.earliest) {
        var eb = el('button', { type: 'button', class: 'choice', 'data-mode': 'earliest', 'aria-pressed': 'false' }, [
          el('strong', { text: 'أقرب موعد' }),
          el('span', { text: d.earliest.label + ' (بتوقيت السعودية)' }),
        ]);
        eb.addEventListener('click', function () { show($('#p-pick'), false); choose('earliest', d.earliest.start, d.earliest.label, d.earliest.opinionDue); });
        box.appendChild(eb);
        var pb = el('button', { type: 'button', class: 'choice', 'data-mode': 'pick', 'aria-pressed': 'false' }, [
          el('strong', { text: 'اختيار تاريخ ووقت' }),
          el('span', { text: 'اختر من المواعيد المتاحة فعليًا خلال الأيام القادمة.' }),
        ]);
        pb.addEventListener('click', function () {
          paid.mode = null;
          $$('.choice', paidForm).forEach(function (c) { c.setAttribute('aria-pressed', String(c === pb)); });
          renderPaidDays(d.days);
        });
        box.appendChild(pb);
      }
      if (!d.earliest && !(d.instant && d.instant.available)) {
        box.appendChild(el('div', { class: 'alert alert-warn', text: 'لا توجد مواعيد متاحة حاليًا خلال الفترة القادمة. يُرجى المحاولة لاحقًا أو التواصل مع المكتب.' }));
      }
    });
  }

  function renderPaidDays(days) {
    show($('#p-pick'), true);
    var wrap = $('#p-days');
    wrap.textContent = '';
    $('#p-times').textContent = 'اختر التاريخ أولًا';
    days.forEach(function (day) {
      var b = el('button', { type: 'button', class: 'chip', 'aria-pressed': 'false' }, [el('strong', { text: day.dayLabel }), el('span', { text: day.shortLabel })]);
      b.addEventListener('click', function () {
        $$('.chip', wrap).forEach(function (c) { c.setAttribute('aria-pressed', String(c === b)); });
        loadSlots(day.date);
      });
      wrap.appendChild(b);
    });
    if (days.length) wrap.querySelector('.chip').click();
  }
  function loadSlots(date) {
    var t = $('#p-times');
    t.textContent = '';
    t.appendChild(el('span', { class: 'spinner' }));
    api('/api/paid/slots?date=' + encodeURIComponent(date)).then(function (d) {
      t.textContent = '';
      if (d.error || !d.slots.length) { t.appendChild(el('span', { class: 'muted small', text: d.error || 'لا توجد أوقات متاحة في هذا اليوم.' })); return; }
      d.slots.forEach(function (s) {
        var b = el('button', { type: 'button', class: 'time-btn', 'aria-pressed': 'false', text: s.time });
        b.addEventListener('click', function () {
          $$('.time-btn', t).forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
          paid.mode = 'scheduled'; paid.start = s.start; paid.label = s.label; paid.opinionDue = d.opinionDue;
          setError($('#p-error2'), '');
        });
        t.appendChild(b);
      });
    });
  }

  function renderReview() {
    var dl = $('#p-review');
    dl.textContent = '';
    var rows = [
      ['الخدمة', 'الاستشارة القانونية الموسعة'],
      ['المدة', cfg.paidDurationLabel],
      ['الموعد', paid.label + (paid.mode === 'instant' ? '' : ' (بتوقيت السعودية)')],
      ['وسيلة التواصل', 'مكالمة مرئية عبر رابط خاص بحجزك'],
      ['الرأي المكتوب', 'خلال ' + cfg.opinionDaysLabel + ' من تاريخ الاستشارة' + (paid.opinionDue ? ' (المتوقع: ' + paid.opinionDue + ')' : '')],
      ['المتابعة', 'سؤال توضيحي واحد بعد استلام الرأي المكتوب'],
      ['الاسم', paidForm.elements.name.value.trim()],
      ['الجوال', paidForm.elements.phone.value.trim()],
      ['التصنيف', paidForm.elements.category.value],
      ['المستندات', paidForm.elements.files.files.length ? paidForm.elements.files.files.length + ' ملف' : 'لا يوجد'],
    ];
    rows.forEach(function (r) { dl.appendChild(el('dt', { text: r[0] })); dl.appendChild(el('dd', { text: r[1] })); });
  }
  function renderHold() {
    var n = $('#p-hold-note');
    n.textContent = paid.mode === 'instant'
      ? 'عند المتابعة يُحجز لك المختص مؤقتًا لمدة ' + cfg.holdLabel + ' لإتمام الدفع. بعد تأكيد الدفع يُؤكَّد الحجز فورًا وتبدأ الاستشارة مباشرة عبر زر الدخول للمكالمة.'
      : 'عند المتابعة يُحجز الموعد (' + paid.label + ') مؤقتًا لمدة ' + cfg.holdLabel + ' لإتمام الدفع، ويُؤكَّد الحجز فورًا بعد نجاح الدفع.';
  }

  paidForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (paid.step !== 4) return;
    var err = $('#p-error');
    setError(err, '');
    var btn = $('#p-submit');
    var fd = new FormData(paidForm);
    fd.set('mode', paid.mode === 'instant' ? 'instant' : 'scheduled');
    if (paid.start) fd.set('start', String(paid.start));
    if (cfg.upgradeToken) fd.set('upgrade', cfg.upgradeToken);
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = 'جارٍ تجهيز صفحة الدفع…';
    api('/api/paid/book', { method: 'POST', body: fd }).then(function (d) {
      if (d.checkoutUrl) { window.location.href = d.checkoutUrl; return; }
      btn.disabled = false;
      btn.textContent = old;
      if (d.code === 'slot_taken' || d.code === 'instant_unavailable') {
        goStep(2);
        loadPaidOptions(d.error + (d.earliest ? ' أقرب موعد متاح: ' + d.earliest.label : ''));
        return;
      }
      setError(err, d.error || 'تعذّر بدء الدفع');
    });
  });

  if (cfg.openPaid) openForm('paid');
})();
