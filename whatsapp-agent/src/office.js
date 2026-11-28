// الاتصال ببرنامج إدارة المكتب عبر «خادم المكتب» على الجهاز نفسه (127.0.0.1).
// كل طلب يُنفّذ بصلاحيات حساب العضو صاحب الرقم في البرنامج، ويُسجّل باسمه.
export class Office {
  constructor({ url, token, fetchImpl = fetch }) {
    this.url = url;
    this.token = token;
    this.fetch = fetchImpl;
    this.members = [];
  }

  async post(path, body) {
    const r = await this.fetch(`${this.url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(30_000),
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error('مفتاح الوكيل غير صالح أو أُلغي من برنامج المكتب');
    if (!r.ok) throw new Error(j.error || `خطأ من خادم المكتب ${r.status}`);
    return j;
  }

  /** الأعضاء المربوطة أرقامهم في البرنامج: [{userId, name, role, phone}] */
  async refreshMembers() {
    this.members = await this.post('/api/agent/members', {});
    return this.members;
  }

  memberByPhone(phone) {
    return this.members.find((m) => m.phone === phone) ?? null;
  }

  /** أمر من أوامر البرنامج بصلاحيات صاحب الرقم. context: group | dm (المبالغ تُحذف في القروب). */
  async call(phone, channel, payload, context = 'group') {
    const r = await this.post('/api/agent/call', { phone, channel, payload, context });
    if (!r.ok) {
      const e = new Error(r.error?.message || 'تعذر تنفيذ الطلب');
      e.code = r.error?.code;
      e.fields = r.error?.fields;
      throw e;
    }
    return r.data;
  }

  changes(since) {
    return this.post('/api/agent/changes', { since });
  }
}
