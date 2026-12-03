import { test } from 'node:test';
import assert from 'node:assert/strict';
import { riyadh, fmtTime, addDays } from '../src/time.js';
import { normalizePhone } from '../src/config.js';
import { confirmationNeeded, resolveUser } from '../src/tools.js';
import { buildDigest } from '../src/scheduler.js';

test('توقيت الرياض', () => {
  assert.deepEqual(riyadh(new Date('2026-11-28T22:30:00Z')), { date: '2026-11-29', time: '01:30', weekday: 0 });
  assert.equal(fmtTime('13:05'), '1:05 م');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('توحيد الأرقام', () => {
  assert.equal(normalizePhone('0551112233'), '966551112233');
  assert.equal(normalizePhone('+966 55 111 2233'), '966551112233');
});

test('قواعد التأكيد', () => {
  assert.equal(confirmationNeeded('create_task', { title: 'x' }), null);
  assert.equal(confirmationNeeded('update_task', { task_id: 'a', title: 'y' }), null);
  assert.ok(confirmationNeeded('update_task', { task_id: 'a', due_date: '2026-12-01' }));
  assert.ok(confirmationNeeded('update_consultation', { consultation_id: 'a', status: 'cancelled' }));
  assert.equal(confirmationNeeded('update_consultation', { consultation_id: 'a', status: 'confirmed' }), null);
  assert.ok(confirmationNeeded('update_meeting', { meeting_id: 'a', start_time: '10:00' }));
});

test('مطابقة الأسماء', () => {
  const users = [{ id: '1', displayName: 'سارة الخيالية' }, { id: '2', displayName: 'أحمد الخيالي' }];
  assert.equal(resolveUser(users, 'ساره').id, '1');
  assert.throws(() => resolveUser(users, 'الخيالي'), /أكثر من/);
  assert.throws(() => resolveUser(users, 'خالد'), /لا يوجد/);
});

test('ملخص الأسبوع', () => {
  const t = buildDigest(
    [
      { kind: 'hearing', title: 'جلسة: قضية تجريبية', date: '2026-11-30', time: '09:00', responsible: 'سارة', status: 'scheduled' },
      { kind: 'consultation', title: 'استشارة', date: '2026-12-01', time: '10:00', responsible: null, status: 'pending' },
      { kind: 'consultation', title: 'ملغاة', date: '2026-12-01', time: '11:00', responsible: 'سارة', status: 'cancelled' },
    ],
    '2026-11-29',
    '2026-12-05',
  );
  assert.match(t, /1 جلسات، 1 استشارات/);
  assert.match(t, /سارة/);
  assert.match(t, /دون مسؤول/);
  assert.doesNotMatch(t, /ملغاة/);
});
