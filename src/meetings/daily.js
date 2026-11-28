'use strict';
// عميل Daily.co: غرفة خاصة (private) لكل حجز، ولا يدخلها إلا من يحمل رمز دخول يصدره الموقع
// للعميل أو لأعضاء المكتب المعيّنين على الحجز فقط.
const config = require('../config');

async function call(method, path, apiKey, body) {
  const res = await fetch(config.DAILY_API_BASE + path, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const t = await res.text();
  let data;
  try {
    data = JSON.parse(t);
  } catch {
    data = { raw: t.slice(0, 300) };
  }
  if (!res.ok) {
    const e = new Error(`Daily ${res.status}: ${data.info || data.error || t.slice(0, 200)}`);
    e.status = res.status;
    throw e;
  }
  return data;
}

async function createRoom(apiKey, { nbf, exp }) {
  const r = await call('POST', '/rooms', apiKey, {
    privacy: 'private',
    properties: {
      nbf: Math.floor(nbf / 1000),
      exp: Math.floor(exp / 1000),
      eject_at_room_exp: true,
      enable_knocking: false,
      enable_screenshare: true,
      enable_chat: true,
      enable_prejoin_ui: true,
      max_participants: 12,
    },
  });
  if (!r.name || !r.url) throw new Error('استجابة غير متوقعة من Daily عند إنشاء الغرفة');
  return { name: r.name, url: r.url };
}

async function updateRoom(apiKey, name, { nbf, exp }) {
  return call('POST', `/rooms/${encodeURIComponent(name)}`, apiKey, {
    properties: { nbf: Math.floor(nbf / 1000), exp: Math.floor(exp / 1000) },
  });
}

async function deleteRoom(apiKey, name) {
  try {
    await call('DELETE', `/rooms/${encodeURIComponent(name)}`, apiKey);
  } catch (e) {
    if (e.status !== 404) throw e;
  }
}

async function createToken(apiKey, { room, userName, isOwner, exp }) {
  const r = await call('POST', '/meeting-tokens', apiKey, {
    properties: {
      room_name: room,
      user_name: userName,
      is_owner: !!isOwner,
      exp: Math.floor(exp / 1000),
      eject_at_token_exp: true,
    },
  });
  if (!r.token) throw new Error('تعذر إنشاء رمز الدخول للاجتماع');
  return r.token;
}

module.exports = { createRoom, updateRoom, deleteRoom, createToken };
