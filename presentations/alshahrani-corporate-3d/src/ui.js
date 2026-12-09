// =====================================================================
// واجهة HTML فوق المشهد: إظهار اللوحات حسب الفصل، التبويبات، البطاقات،
// محدِّد الحجم، الأسعار، اللغة، الصوت، PDF، المشاركة.
// =====================================================================
import { CONTENT } from './content.js';
import { CH } from './chapters.js';
import { renderTop, renderNav, renderSections, renderCV, priceHTML, digits, waLink, chapterLabel, esc } from './render.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (e) {
      /* التخزين غير متاح */
    }
  },
};
export { store };

const SIDE_CHAPTERS = new Set(['services', 'why', 'how', 'team', 'plans', 'contact']);

export function createUI({ onGoto, onLang, onCalm }) {
  const state = {
    lang: 'ar',
    mode: 'monthly',
    approved: new Set(),
    openCards: new Set(),
    emp: 10,
    rev: 0,
    sizeSet: false,
    calm: false,
    sound: false,
    manualTab: null,
    lastSub: null,
    lastCh: null,
    activePlan: -1,
    todayCount: -1,
    pickedRole: -1,
  };
  let audio = null;
  let sectionsEl;
  let lastTabSub = null;

  // -------------------------------------------------------------------
  // التركيب (أو إعادة التركيب عند تبديل اللغة)
  // -------------------------------------------------------------------
  function mount(lang) {
    state.lang = lang;
    const C = CONTENT[lang];
    const html = document.documentElement;
    html.lang = lang;
    html.dir = C.dir;
    document.title = C.meta.title;
    const md = $('meta[name="description"]');
    if (md) md.setAttribute('content', C.meta.description);
    $('#topbar').innerHTML = renderTop(lang);
    sectionsEl = $('#sections');
    sectionsEl.innerHTML = renderSections(lang);
    $('#nav').innerHTML = renderNav(lang);
    $('#nav').setAttribute('aria-label', C.ui.chapters);
    $('#cv').innerHTML = renderCV(lang);
    $('#loader-lang') && $$('#loader-lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    // استعادة الحالة
    $$('[data-today-date]').forEach((el) => (el.textContent = todayLabel(lang)));
    state.approved.forEach((i) => markApproved(i, true));
    state.openCards.forEach((i) => toggleCard(i, true));
    setMode(state.mode);
    const emp = $('#sel-emp');
    if (emp) emp.value = String(state.emp);
    const rev = $('#sel-rev');
    if (rev) rev.value = String(state.rev);
    updateSelector(false);
    setPressed('#btn-calm', state.calm);
    setPressed('#btn-sound', state.sound);
    state.lastSub = null;
    state.lastCh = null;
    lastTabSub = null;
  }

  function todayLabel(lang) {
    const d = new Date();
    try {
      const g = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-arab' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
      const h = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-arab' : 'en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
      return `${g} — ${h}`;
    } catch (e) {
      return d.toDateString();
    }
  }

  const setPressed = (sel, v) => {
    const b = $(sel);
    if (b) b.setAttribute('aria-pressed', String(!!v));
  };

  // -------------------------------------------------------------------
  // الأسعار والمحدِّد
  // -------------------------------------------------------------------
  function setMode(mode) {
    state.mode = mode;
    $$('.ptoggle button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    $$('[data-price]').forEach((el) => (el.innerHTML = priceHTML(el.dataset.price, mode, state.lang)));
  }

  function category(emp, rev) {
    const e = emp <= 5 ? 0 : emp <= 49 ? 1 : emp < 250 ? 2 : 3;
    const r = rev > 0 ? rev - 1 : -1;
    return Math.max(e, r);
  }

  let selTimer = 0;
  function updateSelector(move) {
    const L = CONTENT[state.lang].plans;
    const S = L.selector;
    const out = $('#sel-out');
    const empLabel = state.emp >= 251 ? S.over : digits(state.emp, state.lang);
    if (out) out.textContent = state.emp >= 251 ? S.over : `${empLabel} ${S.employees}`;
    const cat = category(state.emp, state.rev);
    state.recommended = cat;
    const catKey = ['micro', 'small', 'medium', 'large'][cat];
    const plan = L.items[cat];
    const res = $('#sel-result');
    if (res)
      res.innerHTML = `${esc(S.result)}: <b>${esc(plan.name)}</b> <span class="cat">(${esc(S.categories[catKey])})</span> <button type="button" class="link-btn" data-goto="plans:p${cat}">${esc(S.show)}</button>`;
    // روابط واتساب الجاهزة
    $$('[data-wa-plan]').forEach((a) => {
      const it = L.items.find((x) => x.id === a.dataset.waPlan);
      const msg = state.sizeSet ? L.waMsg.replace('{plan}', it.name).replace('{n}', empLabel) : L.waMsgNoSize.replace('{plan}', it.name);
      a.href = waLink(msg);
    });
    if (move) {
      clearTimeout(selTimer);
      selTimer = setTimeout(() => onGoto(`plans:p${cat}`, true), 650);
    }
  }

  // -------------------------------------------------------------------
  // بطاقات «جدول اليوم»
  // -------------------------------------------------------------------
  function toggleCard(i, force) {
    const li = $(`.tcard[data-card="${i}"]`);
    if (!li) return;
    const btn = $('.tcard-main', li);
    const steps = $('.tsteps', li);
    const open = force !== undefined ? force : steps.hidden;
    steps.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    li.classList.toggle('open', open);
    if (open) state.openCards.add(i);
    else state.openCards.delete(i);
  }
  function markApproved(i, on) {
    const b = $(`[data-approve="${i}"]`);
    if (!b) return;
    const T = CONTENT[state.lang].why.today;
    b.textContent = on ? T.approved : T.approve;
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('done', on);
  }

  // -------------------------------------------------------------------
  // التبويبات
  // -------------------------------------------------------------------
  function selectTab(member, name, focus = false) {
    $$('[role="tab"]', member).forEach((t) => {
      const on = t.dataset.tab === name;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    });
    $$('[role="tabpanel"]', member).forEach((p) => (p.hidden = p.dataset.pan !== name));
  }

  // -------------------------------------------------------------------
  // الإشعارات والتلميحات (أول مرة فقط)
  // -------------------------------------------------------------------
  let toastTimer = 0;
  function toast(msg, ms = 3200) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), ms);
  }
  function hintOnce(key, msg) {
    if (store.get('hint-' + key)) return;
    store.set('hint-' + key, '1');
    toast(msg, 3600);
  }

  // -------------------------------------------------------------------
  // الصوت (اختياري، مطفأ افتراضياً)
  // -------------------------------------------------------------------
  function sound(kind) {
    if (!state.sound) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      const t = audio.currentTime;
      const notes = kind === 'alert' ? [880, 1174] : [523, 784, 1046];
      notes.forEach((f, i) => {
        const o = audio.createOscillator();
        const g = audio.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        g.gain.setValueAtTime(0, t + i * 0.09);
        g.gain.linearRampToValueAtTime(0.045, t + i * 0.09 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.6);
        o.connect(g).connect(audio.destination);
        o.start(t + i * 0.09);
        o.stop(t + i * 0.09 + 0.65);
      });
    } catch (e) {
      /* الصوت غير متاح */
    }
  }

  // -------------------------------------------------------------------
  // PDF والمشاركة
  // -------------------------------------------------------------------
  const inApp = /FBAN|FBAV|Instagram|musical_ly|Bytedance|TikTok|WhatsApp|Snapchat|Line\//i.test(navigator.userAgent);
  function printCV() {
    if (inApp || typeof window.print !== 'function') {
      toast(CONTENT[state.lang].ui.inApp, 6000);
      return;
    }
    window.print();
  }
  async function share() {
    const C = CONTENT[state.lang];
    const url = location.href.split('#')[0];
    try {
      if (navigator.share) {
        await navigator.share({ title: C.meta.title, text: C.contact.line1, url });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch (er) {
        /* لا شيء */
      }
      ta.remove();
    }
    toast(C.ui.copied);
  }

  // -------------------------------------------------------------------
  // تفاصيل الخدمة (نافذة)
  // -------------------------------------------------------------------
  function openDetail(i) {
    const C = CONTENT[state.lang];
    const it = C.services.items[i];
    const dlg = $('#dlg');
    const src = $(`.svc[data-sub="s${i}"] .detail-src`);
    $('#dlg-body').innerHTML = `<h2>${esc(it.name)}</h2><p class="def">${esc(it.def)}</p>${src ? src.innerHTML : ''}`;
    $('#dlg-close').textContent = C.ui.close;
    if (dlg.showModal) dlg.showModal();
    else dlg.setAttribute('open', '');
  }

  // -------------------------------------------------------------------
  // الأحداث (تفويض على المستند)
  // -------------------------------------------------------------------
  function bind() {
    document.addEventListener('click', (e) => {
      const g = e.target.closest('[data-goto]');
      if (g) {
        e.preventDefault();
        onGoto(g.dataset.goto);
        return;
      }
      const d = e.target.closest('[data-detail]');
      if (d) return openDetail(+d.dataset.detail);
      const card = e.target.closest('.tcard-main');
      if (card) return toggleCard(+card.closest('.tcard').dataset.card);
      const ap = e.target.closest('[data-approve]');
      if (ap) {
        const i = +ap.dataset.approve;
        const on = !state.approved.has(i);
        if (on) state.approved.add(i);
        else state.approved.delete(i);
        markApproved(i, on);
        if (on) sound('alert');
        return;
      }
      const tab = e.target.closest('[role="tab"]');
      if (tab) {
        state.manualTab = state.lastSub;
        return selectTab(tab.closest('.member'), tab.dataset.tab);
      }
      const md = e.target.closest('.ptoggle button');
      if (md) return setMode(md.dataset.mode);
      if (e.target.closest('#btn-lang')) return onLang(state.lang === 'ar' ? 'en' : 'ar');
      if (e.target.closest('#btn-calm')) {
        state.calm = !state.calm;
        setPressed('#btn-calm', state.calm);
        document.documentElement.classList.toggle('calm', state.calm);
        return onCalm(state.calm);
      }
      if (e.target.closest('#btn-sound')) {
        state.sound = !state.sound;
        setPressed('#btn-sound', state.sound);
        if (state.sound) sound('boot');
        return;
      }
      if (e.target.closest('#btn-pdf')) return printCV();
      if (e.target.closest('#btn-share')) return share();
      if (e.target.closest('#dlg-close')) {
        const dlg = $('#dlg');
        if (dlg.close) dlg.close();
        else dlg.removeAttribute('open');
      }
      const lb = e.target.closest('#loader-lang button');
      if (lb) onLang(lb.dataset.lang);
    });
    document.addEventListener('input', (e) => {
      if (e.target.id === 'sel-emp') {
        state.emp = +e.target.value;
        state.sizeSet = true;
        updateSelector(true);
      }
    });
    document.addEventListener('change', (e) => {
      if (e.target.id === 'sel-rev') {
        state.rev = +e.target.value;
        state.sizeSet = true;
        updateSelector(true);
      }
    });
    // التنقل بالأسهم بين التبويبات
    document.addEventListener('keydown', (e) => {
      const tab = e.target.closest && e.target.closest('[role="tab"]');
      if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      const list = $$('[role="tab"]', tab.parentElement);
      let i = list.indexOf(tab);
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = list.length - 1;
      else i = (i + ((e.key === 'ArrowLeft') !== rtl ? -1 : 1) + list.length) % list.length;
      state.manualTab = state.lastSub;
      selectTab(tab.closest('.member'), list[i].dataset.tab, true);
      e.preventDefault();
    });
  }

  // -------------------------------------------------------------------
  // التحديث لكل إطار: ما يظهر من لوحات حسب موضع التمرير
  // -------------------------------------------------------------------
  function update(loc, p) {
    const C = CONTENT[state.lang];
    const chChanged = loc.ch !== state.lastCh;
    const subChanged = chChanged || loc.sub !== state.lastSub;
    const out = { side: 0, sheet: 0 };
    $('#progress-bar').style.transform = `scaleX(${p.toFixed(4)})`;
    if (chChanged) {
      $('#ch-count').textContent = chapterLabel(loc.n, state.lang);
      $$('[data-nav]').forEach((c) => {
        const on = c.dataset.nav === loc.nav;
        c.classList.toggle('on', on);
        if (on) c.setAttribute('aria-current', 'step');
        else c.removeAttribute('aria-current');
        if (on && c.parentElement.scrollWidth > c.parentElement.clientWidth) {
          const nr = c.parentElement.getBoundingClientRect();
          const cr = c.getBoundingClientRect();
          c.parentElement.scrollBy({ left: cr.left + cr.width / 2 - (nr.left + nr.width / 2), behavior: 'smooth' });
        }
      });
      document.documentElement.dataset.ch = loc.ch;
    }
    if (subChanged) {
      const tok = loc.sub ? `${loc.ch}:${loc.sub}` : loc.ch;
      $$('.sec', sectionsEl).forEach((s) => {
        const toks = s.dataset.show.split(' ');
        const on = toks.includes(loc.ch) || toks.includes(tok);
        s.classList.toggle('on', on);
        s.setAttribute('aria-hidden', String(!on));
        s.inert = !on;
        if (on) $$('.sub', s).forEach((x) => x.classList.toggle('on', x.dataset.sub === loc.sub));
      });
      $$('[data-subchip]').forEach((c) => c.classList.toggle('on', c.dataset.subchip === loc.sub));
      // الخط الزمني لرحلة الملف
      const step = loc.ch === 'how' && loc.sub && loc.sub.startsWith('st') ? +loc.sub.slice(2) : loc.ch === 'how' ? -1 : 6;
      $$('.tl-step').forEach((b, i) => {
        b.classList.toggle('done', i < step);
        b.classList.toggle('on', i === step);
      });
      // تبويبات العضو تتنقل تلقائياً مع التمرير
      if (loc.ch === 'team' && loc.sub && loc.sub !== 'walk' && state.manualTab !== loc.sub) {
        state.manualTab = null;
        $$('.member').forEach((m) => selectTab(m, loc.sub));
      }
      // الباقة النشطة
      const ap = loc.ch === 'plans' ? (loc.sub && loc.sub[0] === 'p' ? +loc.sub.slice(1) : state.recommended ?? 1) : -1;
      if (ap !== state.activePlan) {
        state.activePlan = ap;
        $$('.plan').forEach((c, i) => c.classList.toggle('on', i === ap));
        const card = $(`.plan[data-idx="${ap}"]`);
        const panel = $('#s-plans');
        if (card && panel && loc.sub !== 'intro' && panel.scrollHeight > panel.clientHeight) {
          panel.scrollTo({ top: card.offsetTop - 90, behavior: 'smooth' });
        }
      }
      // التلميحات
      if (loc.ch === 'why' && loc.sub === 'today') hintOnce('alert', C.ui.hintAlert);
      if (loc.ch === 'plans' && loc.sub === 'intro') hintOnce('slider', C.ui.hintSlider);
      if (loc.ch === 'services' && loc.sub === 's0' && matchMedia('(pointer: coarse)').matches) hintOnce('swipe', C.ui.hintSwipe);
      if (loc.ch !== state.lastCh && sectionsEl) $$('.sec.on.sec-side', sectionsEl).forEach((s) => (s.scrollTop = 0));
      state.lastCh = loc.ch;
      state.lastSub = loc.sub;
    }
    // بطاقات جدول اليوم تنزل واحدة تلو الأخرى
    const count = loc.ch === 'why' && loc.sub === 'today' ? Math.min(6, Math.floor(Math.min(1, loc.subT / 0.7) * 6.99)) : loc.ch === 'why' && loc.sub === 'commit' ? 6 : 0;
    if (count !== state.todayCount) {
      state.todayCount = count;
      $$('.tcard').forEach((c, i) => c.classList.toggle('in', i < count));
    }
    // امتلاء الخط الزمني للعضو
    if (loc.ch === 'team') {
      const c = CH.byId.team;
      const f = Math.min(1, Math.max(0, (p - c.subSpans[1].p0) / (c.p1 - c.subSpans[1].p0)));
      $$('.mtimeline').forEach((m) => m.style.setProperty('--fill', f.toFixed(3)));
    }
    // إزاحة المشهد لترك مساحة اللوحة
    const sideCh = SIDE_CHAPTERS.has(loc.ch) && !(loc.ch === 'why' && loc.sub === 'commit');
    if (sideCh) {
      if (window.innerWidth / window.innerHeight < 0.9 || window.innerWidth < 760) out.sheet = 1;
      else out.side = document.documentElement.dir === 'rtl' ? -1 : 1;
    }
    out.activePlan = state.activePlan;
    return out;
  }

  // الوضع الثابت (بلا WebGL): الانتقال إلى القسم مباشرة
  function scrollToSection(token) {
    const [id, sub] = token.split(':');
    const sec = $(`#s-${id === 'walk' ? 'why' : id}`) || $('#s-opening');
    const el = (sub && $(`[data-sub="${sub}"]`, sec)) || sec;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  bind();
  return {
    state,
    mount,
    update,
    toast,
    sound,
    scrollToSection,
    setCalm(v) {
      state.calm = v;
      setPressed('#btn-calm', v);
      document.documentElement.classList.toggle('calm', v);
    },
    roleToast(role) {
      const H = CONTENT[state.lang].how;
      toast(`${H.roles[role]} — ${H.roleText[role]}`, 3600);
    },
  };
}

// إتاحة الإعدادات للتصحيح
