'use strict';
const S = require('../settings');
const B = require('../bookings');
const time = require('../time');
const { audit } = require('../db');
const daily = require('./daily');

const OPEN_BEFORE_MS = 15 * 60000;
const CLOSE_AFTER_MS = 30 * 60000;

function joinWindow(b) {
  return { opensAt: b.start_at - OPEN_BEFORE_MS, closesAt: b.end_at + CLOSE_AFTER_MS };
}
function canJoinNow(b) {
  if (b.kind !== 'paid' || b.attendance === 'in_person' || !['confirmed', 'in_progress'].includes(b.status)) return false;
  const w = joinWindow(b);
  const t = time.now();
  return t >= w.opensAt && t <= w.closesAt;
}
function meetingReady(b) {
  if (b.attendance === 'in_person') return false;
  if (b.meeting_provider === 'daily') return !!b.meeting_room;
  if (b.meeting_provider === 'manual') return !!b.meeting_url;
  return false;
}

/** إنشاء/تحديث غرفة الاجتماع الخاصة بالحجز (Daily). في الوضع اليدوي يُدخل المكتب الرابط. */
async function ensureRoom(bookingId) {
  const b = B.byId(bookingId);
  if (!b || b.kind !== 'paid' || b.attendance === 'in_person' || !['confirmed', 'in_progress'].includes(b.status)) return null;
  const s = S.getAll();
  const provider = b.meeting_provider || s.meeting_provider;
  if (provider !== 'daily') {
    if (!b.meeting_provider && provider) B.update(b.id, { meeting_provider: provider });
    return null;
  }
  if (!s.daily_api_key) {
    B.update(b.id, { meeting_provider: 'daily', meeting_error: 'مفتاح Daily غير مُعدّ' });
    return null;
  }
  const w = joinWindow(b);
  const nbf = w.opensAt;
  try {
    if (b.meeting_room) {
      await daily.updateRoom(s.daily_api_key, b.meeting_room, { nbf, exp: w.closesAt });
      B.update(b.id, { meeting_error: null });
    } else {
      const r = await daily.createRoom(s.daily_api_key, { nbf, exp: w.closesAt });
      B.update(b.id, { meeting_provider: 'daily', meeting_room: r.name, meeting_url: r.url, meeting_error: null });
      audit(b.id, null, 'meeting_created', { room: r.name });
    }
  } catch (e) {
    B.update(b.id, {
      meeting_provider: 'daily',
      meeting_error: String(e.message).slice(0, 300),
      needs_attention: 'تعذّر إنشاء غرفة الاجتماع تلقائيًا — أعد المحاولة أو أدخل رابطًا يدويًا',
    });
    audit(b.id, null, 'meeting_failed', { error: String(e.message).slice(0, 300) });
  }
  return B.byId(b.id);
}

/** رابط دخول شخصي: للعميل أو لعضو معيّن على الحجز فقط */
async function joinUrl(b, { userName, isOwner }) {
  if (b.meeting_provider === 'daily' && b.meeting_room && b.meeting_url) {
    const s = S.getAll();
    const token = await daily.createToken(s.daily_api_key, {
      room: b.meeting_room,
      userName: String(userName).slice(0, 60),
      isOwner,
      exp: joinWindow(b).closesAt,
    });
    return `${b.meeting_url}?t=${encodeURIComponent(token)}`;
  }
  if (b.meeting_provider === 'manual' && b.meeting_url) return b.meeting_url;
  return null;
}

module.exports = { joinWindow, canJoinNow, meetingReady, ensureRoom, joinUrl, OPEN_BEFORE_MS, CLOSE_AFTER_MS };
