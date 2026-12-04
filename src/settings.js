'use strict';
const { get, all, run } = require('./db');
const { encrypt, decrypt } = require('./security');
const config = require('./config');

const SECRET_KEYS = new Set([
  'moyasar_secret_key',
  'moyasar_webhook_secret',
  'daily_api_key',
  'taqnyat_token',
  'unifonic_app_sid',
  'smtp_pass',
  'whatsapp_token',
]);

const DEFAULTS = {
  // بيانات المكتب
  office_name: 'مكتب المحامي محمد إبراهيم الشهراني للمحاماة والتوثيق والاستشارات القانونية',
  office_phone: '',
  office_email: '',
  office_address: '',
  office_license: '481664', // رقم ترخيص المحاماة (يظهر في أسفل الصفحة)
  office_map_url: 'https://maps.app.goo.gl/gFHcrmD8iEz6Qrpj7', // موقع المكتب على خرائط Google
  social_tiktok: 'i14i24', // اسم المستخدم أو رابط الحساب
  social_snapchat: 'i14i24',
  site_url: config.BASE_URL,

  // أيام العمل (0 = الأحد ... 6 = السبت)
  work_days: [0, 1, 2, 3, 4],
  categories: [
    'أحوال شخصية وأسرة',
    'عمالي',
    'تجاري وشركات',
    'عقاري وإيجارات',
    'جزائي',
    'إداري',
    'تنفيذ',
    'توثيق وعقود',
    'أخرى',
  ],

  // الاستشارة المجانية
  free_enabled: true,
  free_duration_min: 10,
  free_buffer_min: 0,
  // حدود داخلية للفترتين (لقبول الحجز وترتيبه فقط) — لا تظهر للعميل؛ يرى «صباحًا» أو «مساءً» دون وقت محدد
  free_morning_start: '08:00',
  free_morning_end: '14:00',
  free_evening_start: '16:00',
  free_evening_end: '22:00',
  free_max_per_period: null, // حد أعلى اختياري لسعة الفترة (في الوضع المحسوب)
  free_capacity_mode: 'fixed', // fixed: عدد ثابت لكل فترة | computed: حسب المستشارين والمدة
  free_fixed_capacity: 10, // سعة كل فترة (صباحية ومسائية) في الوضع الثابت
  free_days_ahead: 1, // 1 = الحجز المجاني لنفس اليوم فقط
  free_waitlist_enabled: true,
  free_duty_blocks_paid: false, // المكالمات المجانية مرنة داخل الفترة فلا تحجب مواعيد الموسعة الثابتة
  free_max_attempts: 2,

  // الاستشارة الموسعة
  paid_enabled: false, // تفعيل الحجز المدفوع للعملاء (لا يعمل إلا مع اكتمال الإعداد)
  paid_price_halalas: 30000, // 300 ريال — السعر المعتمد من المكتب (قابل للتعديل من لوحة الإدارة)
  vat_registered: false,
  vat_rate: 15,
  price_includes_vat: false,
  vat_number: '',
  paid_duration_min: 60,
  // الدوام الرسمي للاستشارة الموسعة: كل المواعيد داخله فقط، في أيام العمل
  paid_office_hours: [{ start: '08:00', end: '14:00' }, { start: '16:00', end: '22:00' }],
  paid_buffer_min: 15,
  paid_slot_step_min: 30,
  paid_min_notice_min: 180,
  paid_days_ahead: 30,
  hold_minutes: 15,
  opinion_business_days: 3,
  followup_hours: 48,
  instant_enabled: true,
  reminder_hours: [24, 1],

  // الاستشارة الشاملة (الباقة الثالثة): حضوري أو مرئي، بأولوية حجز لليوم أو الغد، ومتابعة لمدة محددة
  comp_enabled: true,
  comp_price_halalas: 90000, // 900 ريال
  comp_duration_min: 90,
  comp_days_ahead: 1, // 1 = مواعيد اليوم والغد فقط (أولوية الحجز)
  comp_followup_days: 14, // مدة المتابعة والاستفسارات بعد الاستشارة
  comp_max_followups: 10, // حد أعلى لعدد الاستفسارات خلال مدة المتابعة

  // النصوص والسياسات (مسودات قابلة للتعديل — يجب أن يراجعها المكتب)
  policies_reviewed: false,
  policy_version: '2',
  scope_text:
    'تقتصر الاستشارة على الموضوع والوقائع والمستندات التي يقدّمها العميل عند الحجز، ويُبنى الرأي على صحتها واكتمالها.\n\n' +
    'لا تشمل الاستشارة الترافع أو تمثيل العميل أمام أي جهة، ولا صياغة العقود أو المذكرات، ما لم يُتفق على ذلك كتابيًا باتفاق مستقل. وتُستثنى الاستشارة الشاملة التي تشمل صياغة مستند واحد فقط (إنذار أو خطاب أو رد) في موضوع الاستشارة نفسه.\n\n' +
    'الرأي القانوني تقدير مهني وفق الأنظمة المعمول بها في المملكة العربية السعودية، ولا يُعد ضمانًا لنتيجة قضائية أو إدارية.',
  cancellation_text:
    'الاستشارة الموسعة: يمكن طلب إلغائها أو تعديل موعدها قبل 24 ساعة على الأقل من الموعد، ويُسترد المبلغ كاملًا.\n\n' +
    'الاستشارة الشاملة: لأنها تُحجز بأولوية لنفس اليوم أو اليوم التالي، يمكن طلب إلغائها أو تعديل موعدها قبل 6 ساعات على الأقل من الموعد، ويُسترد المبلغ كاملًا. ' +
    'إذا طُلب الإلغاء خلال الساعات الست السابقة للموعد يُسترد 50% من المبلغ. ولا يُسترد المبلغ بعد بدء الاستشارة، أو عند عدم حضور العميل في الموعد دون إشعار مسبق.\n\n' +
    'إذا تعذّر على المكتب تقديم الخدمة لأي سبب، بما في ذلك وجود تعارض مصالح، يُعرض على العميل موعد بديل أو استرداد المبلغ كاملًا.\n\n' +
    'تُعاد المبالغ المستردة إلى وسيلة الدفع نفسها خلال المدة التي يحددها مزوّد الدفع والبنك.',
  privacy_text:
    'نجمع الاسم ورقم الجوال والمدينة ورقم الهوية الوطنية أو الإقامة أو جواز السفر والبريد (إن وُجد) ووصف الموضوع والمستندات، لغرض التحقق من الهوية ومراجعة تعارض المصالح وتقديم الاستشارة والتواصل معك فقط.\n\n' +
    'يُحفظ رقم الهوية مشفّرًا، ولا يظهر كاملًا إلا لأعضاء المكتب المخوّلين.\n\n' +
    'تُحفظ المستندات في تخزين خاص غير متاح للعموم، ولا يطّلع عليها إلا أعضاء المكتب المكلّفون بموضوعك، وتُتاح لك عبر رابط خاص بحجزك.\n\n' +
    'لا نجمع بيانات البطاقات ولا نخزّنها؛ تتم عملية الدفع لدى مزوّد الدفع مباشرة.\n\n' +
    'نتعامل مع بياناتك وفق نظام حماية البيانات الشخصية في المملكة العربية السعودية، ويمكنك طلب حذف بياناتك بالتواصل مع المكتب ما لم يلزم الاحتفاظ بها نظامًا.',
  terms_text:
    'طلب الاستشارة أو حجزها لا يعني قبول المكتب الترافع أو التوكيل في الموضوع، ولا ينشئ علاقة تمثيل قانوني.\n\n' +
    'يراجع المكتب تعارض المصالح قبل الاطلاع التفصيلي على الموضوع، وقد يعتذر عن تقديم الخدمة عند وجود تعارض مع استرداد كامل المبلغ المدفوع.\n\n' +
    'الاستشارة المجانية توجيه أولي هاتفي لمدة محدودة، ولا تتضمن اختيار الوقت أو مراجعة المستندات أو رأيًا مكتوبًا أو صياغة مستندات أو متابعة بعد المكالمة.\n\n' +
    'خصم مبلغ الاستشارة من الأتعاب: يُخصم مبلغ الاستشارة الموسعة من أتعاب المكتب إذا وقّع العميل عقد التوكيل مع المكتب في موضوع الاستشارة نفسه خلال 30 يومًا من تاريخ الاستشارة. ولا يُصرف المبلغ نقدًا، ولا يُنقل إلى موضوع آخر أو شخص آخر.\n\n' +
    'العميل مسؤول عن صحة البيانات والمستندات المقدّمة، والرأي المكتوب للاستخدام الشخصي للعميل في الموضوع المحدد.',

  // التكاملات
  payment_provider: 'moyasar',
  moyasar_secret_key: '',
  moyasar_webhook_secret: '',
  meeting_provider: '', // 'daily' | 'manual'
  daily_api_key: '',
  sms_provider: '', // 'taqnyat' | 'unifonic'
  taqnyat_token: '',
  taqnyat_sender: '',
  unifonic_app_sid: '',
  unifonic_sender: '',
  smtp_host: '',
  smtp_port: 587,
  smtp_secure: false,
  smtp_user: '',
  smtp_pass: '',
  smtp_from: '',
  notify_staff_sms: true,
  // تنبيه المكتب بكل حجز جديد (بريد و/أو واتساب)
  office_notify_emails: '', // مفصولة بفاصلة
  office_notify_whatsapp: '', // أرقام مفصولة بفاصلة
  whatsapp_phone_number_id: '', // من WhatsApp Cloud API (Meta)
  whatsapp_token: '',
  whatsapp_template: 'new_booking',
  whatsapp_template_lang: 'ar',
};

let cache = null;
function load() {
  if (cache) return cache;
  const s = structuredClone(DEFAULTS);
  for (const row of all('SELECT key, value FROM settings')) {
    if (!(row.key in DEFAULTS)) continue;
    try {
      let v = JSON.parse(row.value);
      if (SECRET_KEYS.has(row.key) && v) v = decrypt(v);
      s[row.key] = v;
    } catch {
      /* تجاهل القيم التالفة */
    }
  }
  cache = s;
  return s;
}
function getAll() {
  return load();
}
function getSetting(key) {
  return load()[key];
}
function setMany(obj) {
  const t = Date.now();
  for (const [k, v] of Object.entries(obj)) {
    if (!(k in DEFAULTS)) throw new Error(`إعداد غير معروف: ${k}`);
    const stored = SECRET_KEYS.has(k) && v ? encrypt(v) : v;
    run(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      k,
      JSON.stringify(stored),
      t,
    );
  }
  cache = null;
}
function resetCache() {
  cache = null;
}

function mask(v) {
  if (!v) return '';
  const s = String(v);
  return s.length <= 8 ? '••••' : `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

// ---------- الباقات المدفوعة ----------
// الموسعة والشاملة كلاهما حجز مدفوع (kind = 'paid')، ويُميّزهما عمود package في قاعدة البيانات.
const PACKAGES = {
  extended: { key: 'extended', name: 'الاستشارة الموسعة', short: 'موسعة', refPrefix: 'P', priceKey: 'paid_price_halalas', durationKey: 'paid_duration_min' },
  comprehensive: { key: 'comprehensive', name: 'الاستشارة الشاملة', short: 'شاملة', refPrefix: 'C', priceKey: 'comp_price_halalas', durationKey: 'comp_duration_min' },
};
const ATTENDANCE = { video: 'مكالمة مرئية', in_person: 'حضوريًا في مقر المكتب' };
function pkgOf(key) {
  return PACKAGES[key] || PACKAGES.extended;
}
function pkgDuration(s, key) {
  return s[pkgOf(key).durationKey];
}
/** آخر يوم يُعرض للحجز: الشاملة لها أولوية اليوم أو الغد فقط */
function pkgDaysAhead(s, key) {
  return pkgOf(key).key === 'comprehensive' ? Math.min(Number(s.comp_days_ahead) || 0, s.paid_days_ahead) : s.paid_days_ahead;
}

// ---------- السعر والضريبة ----------
function priceBreakdown(s = load(), pkg = 'extended') {
  const price = s[pkgOf(pkg).priceKey];
  if (!Number.isInteger(price) || price <= 0) return null;
  if (!s.vat_registered) return { subtotal: price, vat: 0, total: price, vatRate: 0 };
  const r = Number(s.vat_rate) / 100;
  if (s.price_includes_vat) {
    const subtotal = Math.round(price / (1 + r));
    return { subtotal, vat: price - subtotal, total: price, vatRate: Number(s.vat_rate) };
  }
  const vat = Math.round(price * r);
  return { subtotal: price, vat, total: price + vat, vatRate: Number(s.vat_rate) };
}
function fmtSAR(halalas) {
  if (halalas == null) return '';
  const v = halalas / 100;
  const str = Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${str} ريال`;
}

// ---------- جاهزية التشغيل ----------
function paymentMode(s = load()) {
  const k = s.moyasar_secret_key || '';
  if (!k) return 'none';
  if (k.startsWith('sk_test_')) return 'test';
  if (k.startsWith('sk_live_')) return 'live';
  return 'unknown';
}
function readiness() {
  const s = load();
  // المستشار متاح طوال الدوام الرسمي ما لم يُحدَّد له جدول خاص
  const consultants = (s.paid_office_hours || []).length
    ? get('SELECT COUNT(*) c FROM users u WHERE u.active = 1 AND u.is_consultant = 1 AND u.accepts_paid = 1').c
    : 0;
  const freeConsultants = get(
    'SELECT COUNT(*) c FROM users WHERE active = 1 AND is_consultant = 1 AND (free_morning = 1 OR free_evening = 1)',
  ).c;
  const siteUrlOk = /^https:\/\//.test(s.site_url || '') || (!config.isProd && /^http:\/\/(localhost|127\.0\.0\.1)/.test(s.site_url || ''));
  const checks = [
    { key: 'price', label: 'سعر الاستشارة الموسعة', ok: !!priceBreakdown(s), required: true, hint: 'حدّد السعر من «الأسعار والنصوص».' },
    { key: 'payment', label: 'مفاتيح بوابة الدفع (ميسّر)', ok: !!(s.moyasar_secret_key && s.moyasar_webhook_secret), required: true, hint: 'أدخل المفتاح السري وسرّ الإشعارات (Webhook) من لوحة ميسّر.' },
    { key: 'site_url', label: 'رابط الموقع العام (HTTPS)', ok: siteUrlOk, required: true, hint: 'مطلوب لاستقبال إشعارات الدفع وإرسال روابط الحجز.' },
    { key: 'meeting', label: 'وسيلة الاجتماعات المرئية', ok: s.meeting_provider === 'manual' || (s.meeting_provider === 'daily' && !!s.daily_api_key), required: true, hint: 'اختر Daily (روابط تلقائية خاصة) أو الإدخال اليدوي للرابط.' },
    { key: 'consultants', label: 'مستشار يقدّم الاستشارة الموسعة، ودوام رسمي محدد', ok: consultants > 0, required: true, hint: 'فعّل «يقدّم الاستشارة الموسعة» لعضو في صفحة الفريق، وحدد الدوام الرسمي في «الأسعار والنصوص».' },
    { key: 'policies', label: 'مراجعة السياسات والنصوص واعتمادها', ok: !!s.policies_reviewed, required: true, hint: 'راجع نطاق الخدمة وسياسة الإلغاء والخصوصية والشروط ثم اعتمدها.' },
    { key: 'free_consultants', label: 'مستشار مناوب للاستشارات المجانية', ok: freeConsultants > 0, required: false, hint: 'بدونه تُعرض الفترات المجانية مغلقة.' },
    { key: 'office_alerts', label: 'تنبيه المكتب بالحجوزات الجديدة (بريد/واتساب)', ok: officeAlertsConfigured(s), required: false, hint: 'حدّد مسؤول الحجوزات من صفحة الفريق مع إعداد SMTP للبريد، أو WhatsApp Cloud API للواتساب.' },
    { key: 'notifications', label: 'وسيلة إرسال التأكيدات والتذكيرات (SMS/بريد)', ok: !!(smsConfigured(s) || s.smtp_host), required: false, hint: 'اختياري: بدونها لا تُرسل رسائل، ويبقى رابط الحجز ظاهرًا للعميل.' },
  ];
  const paidReady = checks.filter((c) => c.required).every((c) => c.ok);
  const paidOpen = paidReady && !!s.paid_enabled;
  // الشاملة تعمل بالإعداد نفسه (الدفع والاجتماعات والمستشارين) مع سعرها الخاص
  const compOpen = paidOpen && !!s.comp_enabled && !!priceBreakdown(s, 'comprehensive');
  return { checks, paidReady, paidOpen, compOpen, mode: paymentMode(s) };
}
function smsConfigured(s = load()) {
  if (s.sms_provider === 'taqnyat') return !!(s.taqnyat_token && s.taqnyat_sender);
  if (s.sms_provider === 'unifonic') return !!(s.unifonic_app_sid && s.unifonic_sender);
  return false;
}
function whatsappConfigured(s = load()) {
  return !!(s.whatsapp_phone_number_id && s.whatsapp_token && s.whatsapp_template);
}
function listOf(v) {
  return String(v || '').split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
}
function officeAlertsConfigured(s = load()) {
  const mgr = require('./perms').bookingManager();
  const hasEmail = listOf(s.office_notify_emails).length > 0 || !!mgr?.email;
  const hasWa = listOf(s.office_notify_whatsapp).length > 0 || !!mgr?.phone;
  return (hasEmail && !!s.smtp_host) || (hasWa && whatsappConfigured(s));
}
function instantPossible(s = load()) {
  return !!s.instant_enabled && s.meeting_provider === 'daily' && !!s.daily_api_key;
}
function siteUrl(req) {
  const s = load();
  if (s.site_url) return s.site_url.replace(/\/+$/, '');
  if (req) return `${req.protocol}://${req.get('host')}`;
  return `http://localhost:${config.PORT}`;
}

module.exports = {
  DEFAULTS, SECRET_KEYS, getAll, getSetting, setMany, resetCache, mask,
  priceBreakdown, fmtSAR, readiness, paymentMode, smsConfigured, instantPossible, siteUrl,
  PACKAGES, ATTENDANCE, pkgOf, pkgDuration, pkgDaysAhead,
  whatsappConfigured, officeAlertsConfigured, listOf,
};
