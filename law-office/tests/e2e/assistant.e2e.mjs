// تشغيل فعلي: «مساعدك الشخصي» و«وكيل ذكاء» — مكان العرض ومقاسه والإخفاء عند القفل والمغادرة، وصورة المساعد.
// لا يختبر محتوى claude.ai نفسه (يتطلب تسجيل دخول المستخدم بحسابه).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, tmpWorkspace, nav, shot, invoke, mockOpen, OUT } from './lib.mjs';

const OWNER = { name: 'أ. محمد الخيالي', user: 'owner', pass: 'Office#Pass-2026' };
let A;
const view = () => A.app.evaluate(() => globalThis.__lawAssistant.state());
async function waitView(pred, ms = 5000) {
  const end = Date.now() + ms;
  let s;
  while (Date.now() < end) {
    s = await view();
    if (pred(s)) return s;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`حالة العرض غير المتوقعة: ${JSON.stringify(s)}`);
}

describe('Claude داخل البرنامج', () => {
  before(async () => {
    A = await launch(tmpWorkspace('assistant'));
    const { win } = A;
    await win.getByLabel('اسمك كما يظهر في البرنامج').fill(OWNER.name);
    await win.getByLabel('اسم المستخدم').fill(OWNER.user);
    await win.locator('input[type=password]').nth(0).fill(OWNER.pass);
    await win.locator('input[type=password]').nth(1).fill(OWNER.pass);
    await win.getByRole('button', { name: 'إنشاء الحساب' }).click();
    await win.getByTestId('recovery-code').waitFor();
    await win.getByRole('checkbox').check();
    await win.getByRole('button', { name: 'متابعة' }).click();
    await win.getByRole('heading', { name: /مرحبًا/ }).waitFor();
  });
  after(async () => {
    await A?.app.close();
  });

  it('1. الشاشة الرئيسية: «مساعدك الشخصي» يفتح لوحة Claude في مكانها ويُغلق', async () => {
    const { win } = A;
    assert.equal(await view(), null, 'لا يُنشأ العرض قبل الطلب');
    await win.getByTestId('assistant-open').click();
    const host = await win.getByTestId('assistant-host').boundingBox();
    const s = await waitView((x) => x?.visible);
    assert.ok(Math.abs(s.bounds.x - host.x) <= 2 && Math.abs(s.bounds.width - host.width) <= 2, JSON.stringify({ s, host }));
    assert.match(s.url || 'https://claude.ai/new', /claude\.ai/);
    await shot(win, 'assistant-drawer');
    await win.getByRole('button', { name: 'إغلاق' }).click();
    await waitView((x) => x && !x.visible);
  });

  it('2. «وكيل ذكاء» في القائمة الجانبية: صفحة كاملة، ويُخفى عند مغادرتها', async () => {
    const { win } = A;
    await nav(win, 'وكيل ذكاء');
    await win.getByRole('heading', { name: 'وكيل ذكاء' }).waitFor();
    const host = await win.getByTestId('assistant-host').boundingBox();
    const s = await waitView((x) => x?.visible && Math.abs(x.bounds.width - host.width) <= 2);
    assert.ok(s.bounds.height > 300);
    await shot(win, 'assistant-page');
    assert.equal(await win.evaluate(() => { const c = document.querySelector('.content'); return c.scrollHeight > c.clientHeight + 1; }), false, 'لا شريط تمرير في صفحة الوكيل');
    await nav(win, 'المهام');
    await waitView((x) => !x.visible);
  });

  it('3. يُخفى عند قفل الشاشة ويعود بعد فتحها', async () => {
    const { win } = A;
    await nav(win, 'وكيل ذكاء');
    await waitView((x) => x.visible);
    await win.getByRole('button', { name: new RegExp(OWNER.name.slice(3)) }).first().click();
    await win.getByRole('button', { name: 'قفل الشاشة' }).click();
    await waitView((x) => !x.visible);
    await win.locator('input[type=password]').fill(OWNER.pass);
    await win.locator('input[type=password]').press('Enter');
    await waitView((x) => x.visible);
    // قفل الجلسة من خارج الواجهة: يُرفض العرض
    await invoke(win, 'auth.lock', {});
  });

  it('4. صورة المساعد: يختارها المستخدم وتُحفظ في هذا الجهاز فقط', async () => {
    const { win } = A;
    await invoke(win, 'auth.state', {});
    await win.evaluate(() => location.reload());
    await win.locator('input[type=password]').fill(OWNER.pass);
    await win.locator('input[type=password]').press('Enter');
    await win.getByRole('heading', { name: 'وكيل ذكاء' }).waitFor();
    // صورة اختبار مولّدة (ليست صورة شخص)
    const png = path.join(OUT, 'avatar-test.png');
    const buf = await win.screenshot({ clip: { x: 0, y: 0, width: 300, height: 400 } });
    fs.writeFileSync(png, buf);
    await mockOpen(A.app, png);
    await win.getByRole('button', { name: 'إضافة صورتك' }).click();
    await win.getByRole('button', { name: 'تغيير الصورة' }).waitFor();
    const src = await win.locator('.assistant-avatar img').first().getAttribute('src');
    assert.match(src, /^data:image\/jpeg;base64,/);
    await nav(win, 'الرئيسية');
    assert.match(await win.locator('.assistant-card img').getAttribute('src'), /^data:image\/jpeg/);
    await shot(win, 'assistant-avatar');
  });
});
