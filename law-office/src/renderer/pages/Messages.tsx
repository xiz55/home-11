// البريد الداخلي: رسائل بين مستخدمي البرنامج — الوارد والمرسل والأرشيف، والردود، واختيار المستلمين أو «الجميع».
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, Inbox, MailPlus, Reply, ReplyAll, Search, Send, Users, Briefcase, MailOpen } from 'lucide-react';
import { Badge, Button, Empty, ErrorBox, Loading, Select, Tabs, TextArea, TextInput, Ltr, toast } from '../components/ui';
import { FormModal, save } from '../forms/common';
import { api, invalidate } from '../lib/api';
import { useApi, useForm } from '../lib/hooks';
import { useSession } from '../lib/session';
import { fmtDateTime } from '../../shared/dates';

type Box = 'inbox' | 'sent' | 'archive';

/** عدد الرسائل غير المقروءة (للأيقونة في القائمة) — يتحدث تلقائيًا. */
export function useUnreadMessages() {
  const q = useApi(() => api('messages.unreadCount', {}), []);
  const { reload } = q;
  useEffect(() => {
    const t = window.setInterval(reload, 20_000);
    const onFocus = () => reload();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [reload]);
  return q.data?.unread ?? 0;
}

function shortTime(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' });
  return fmtDateTime(iso);
}

function ComposeModal({ onClose, reply }: { onClose: () => void; reply?: { replyTo: string; subject: string; to: string[] } }) {
  const { state } = useSession();
  const me = state?.user?.id;
  const users = useApi(() => api('users.assignable', {}), []);
  const cases = useApi(() => api('cases.options', {}), []);
  const f = useForm({ to: reply?.to ?? ([] as string[]), toAll: false, subject: '', body: '', caseId: '' });
  const others = (users.data ?? []).filter((u) => u.id !== me);
  const toggle = (id: string) => f.set('to', f.values.to.includes(id) ? f.values.to.filter((x) => x !== id) : [...f.values.to, id]);
  return (
    <FormModal
      title={reply ? `رد: ${reply.subject.replace(/^رد:\s*/, '')}` : 'رسالة جديدة'}
      size="wide"
      onClose={onClose}
      dirty={f.dirty}
      submitLabel="إرسال"
      onSubmit={async () => {
        if (!f.values.toAll && !f.values.to.length) return void f.setErrors({ recipientIds: 'اختر مستلمًا واحدًا على الأقل أو «الجميع»' });
        if (!reply && !f.values.subject.trim()) return void f.setErrors({ subject: 'اكتب موضوع الرسالة' });
        const r = await save(
          f,
          () => api('messages.send', { recipientIds: f.values.toAll ? [] : f.values.to, toAll: f.values.toAll, subject: f.values.subject, body: f.values.body, caseId: f.values.caseId || null, replyTo: reply?.replyTo ?? null }),
          'أُرسلت الرسالة',
        );
        if (r) {
          invalidate();
          onClose();
        }
      }}
    >
      <div className="stack g2">
        <div className="field">
          <label>إلى</label>
          <div className="recipients" role="group" aria-label="المستلمون">
            <button type="button" className={`chip-toggle ${f.values.toAll ? 'on' : ''}`} aria-pressed={f.values.toAll} onClick={() => f.set('toAll', !f.values.toAll)}>
              <Users size={16} /> الجميع
            </button>
            {others.map((u) => (
              <button type="button" key={u.id} disabled={f.values.toAll} className={`chip-toggle ${f.values.toAll || f.values.to.includes(u.id) ? 'on' : ''}`} aria-pressed={f.values.toAll || f.values.to.includes(u.id)} onClick={() => toggle(u.id)}>
                {u.displayName}
              </button>
            ))}
            {users.data && !others.length && <span className="help">لا يوجد مستخدمون آخرون. أضف الموظفين من الإعدادات ← المستخدمون والصلاحيات.</span>}
          </div>
          {f.errors.recipientIds && <div className="error" role="alert">{f.errors.recipientIds}</div>}
        </div>
        {!reply && <TextInput label="الموضوع" required {...f.bind('subject')} onChange={(v) => f.set('subject', v)} maxLength={300} />}
        <TextArea label="الرسالة" required rows={8} {...f.bind('body')} onChange={(v) => f.set('body', v)} maxLength={50000} />
        {!reply && (
          <Select
            label="ربط بقضية (اختياري)"
            value={f.values.caseId}
            onChange={(v) => f.set('caseId', v)}
            placeholder="دون ربط"
            options={(cases.data ?? []).map((c) => ({ value: c.id, label: `${c.fileNo} — ${c.title}` }))}
          />
        )}
      </div>
    </FormModal>
  );
}

function Thread({ id, box, onDone }: { id: string; box: Box; onDone: () => void }) {
  const navigate = useNavigate();
  const q = useApi(() => api('messages.open', { id }), [id]);
  const [reply, setReply] = useState<null | { all: boolean }>(null);
  useEffect(() => {
    // فتح الرسالة يعلّمها مقروءة: تحديث العداد والقائمة
    if (q.data) invalidate();
  }, [q.data]);
  if (q.loading && !q.data) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} />;
  const t = q.data!;
  const last = t.messages[t.messages.length - 1];
  const lastIncoming = [...t.messages].reverse().find((m) => !m.mine) ?? last;
  const replyTo = (all: boolean) => {
    const ids = new Set<string>();
    if (!lastIncoming.mine) ids.add(lastIncoming.senderId);
    if (all || lastIncoming.mine) for (const r of lastIncoming.recipients) ids.add(r.id);
    if (all) ids.add(lastIncoming.senderId);
    return [...ids];
  };
  return (
    <div className="thread">
      <div className="thread-head">
        <h2>{t.subject}</h2>
        <div className="row">
          <Button size="sm" icon={<Reply />} onClick={() => setReply({ all: false })}>رد</Button>
          {(lastIncoming.recipients.length > 1 || lastIncoming.toAll) && <Button size="sm" icon={<ReplyAll />} onClick={() => setReply({ all: true })}>رد على الجميع</Button>}
          {box !== 'sent' && (
            <Button
              size="sm"
              variant="ghost"
              icon={t.archived ? <ArchiveRestore /> : <Archive />}
              onClick={async () => {
                await api('messages.archive', { id, archived: !t.archived });
                toast.success(t.archived ? 'أُعيدت إلى الوارد' : 'نُقلت إلى الأرشيف');
                invalidate();
                onDone();
              }}
            >
              {t.archived ? 'إعادة للوارد' : 'أرشفة'}
            </Button>
          )}
          {box === 'inbox' && (
            <Button
              size="sm"
              variant="ghost"
              icon={<MailOpen />}
              onClick={async () => {
                await api('messages.markUnread', { id: lastIncoming.id });
                invalidate();
                onDone();
              }}
            >
              غير مقروءة
            </Button>
          )}
        </div>
      </div>
      {t.messages.map((m) => (
        <article key={m.id} className={`msg ${m.mine ? 'mine' : ''}`}>
          <header>
            <b>{m.mine ? 'أنت' : m.senderName}</b>
            <span className="muted">{fmtDateTime(m.createdAt)}</span>
          </header>
          <div className="to help">
            إلى: {m.toAll ? 'الجميع' : m.recipients.map((r) => r.name).join('، ')}
            {m.mine && m.recipients.length > 0 && (
              <span> — قرأها {m.recipients.filter((r) => r.readAt).length} من {m.recipients.length}</span>
            )}
          </div>
          <div className="body">{m.body}</div>
          {m.case && (
            <button className="case-link" onClick={() => navigate(`/cases/${m.case!.id}`)}>
              <Briefcase size={16} /> <Ltr>{m.case.fileNo}</Ltr> — {m.case.title}
            </button>
          )}
        </article>
      ))}
      {reply && <ComposeModal onClose={() => setReply(null)} reply={{ replyTo: last.id, subject: t.subject, to: replyTo(reply.all) }} />}
    </div>
  );
}

export function MessagesPage() {
  const [sp, setSp] = useSearchParams();
  const box = (['inbox', 'sent', 'archive'].includes(sp.get('box') ?? '') ? sp.get('box') : 'inbox') as Box;
  const open = sp.get('id');
  const [query, setQuery] = useState('');
  const [compose, setCompose] = useState(false);
  const list = useApi(() => api('messages.list', { box, query: query || null }), [box, query]);
  const unread = useUnreadMessages();
  const setParams = (p: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(p)) v === null ? n.delete(k) : n.set(k, v);
    setSp(n, { replace: true });
  };
  const items = useMemo(() => list.data ?? [], [list.data]);
  return (
    <div className="stack g3">
      <div className="page-head">
        <div>
          <h1>البريد الداخلي</h1>
          <div className="sub">رسائل بين أعضاء المكتب داخل البرنامج — محفوظة في جهاز المكتب فقط</div>
        </div>
        <Button variant="primary" icon={<MailPlus />} onClick={() => setCompose(true)}>رسالة جديدة</Button>
      </div>
      <Tabs
        tabs={[
          { key: 'inbox', label: 'الوارد', count: unread || undefined },
          { key: 'sent', label: 'المرسل' },
          { key: 'archive', label: 'الأرشيف' },
        ]}
        value={box}
        onChange={(k) => setParams({ box: k, id: null })}
      />
      <div className={`mailbox ${open ? 'has-open' : ''}`}>
        <div className="mail-list card">
          <div className="mail-search">
            <Search size={18} />
            <input placeholder="بحث في الرسائل" aria-label="بحث في الرسائل" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {list.loading && !list.data ? (
            <Loading />
          ) : list.error ? (
            <ErrorBox error={list.error} onRetry={list.reload} />
          ) : !items.length ? (
            <Empty icon={<Inbox />} title={box === 'inbox' ? 'لا توجد رسائل واردة' : box === 'sent' ? 'لم ترسل رسائل بعد' : 'الأرشيف فارغ'} />
          ) : (
            <ul className="list-plain">
              {items.map((m) => (
                <li key={m.id}>
                  <button className={`mail-item ${m.unread ? 'unread' : ''} ${open === m.id ? 'active' : ''}`} onClick={() => setParams({ id: m.id })}>
                    <span className="who">
                      {m.unread && <span className="unread-dot" aria-label="غير مقروءة" />}
                      {box === 'sent' ? `إلى: ${m.toAll ? 'الجميع' : m.recipients.map((r) => r.name).join('، ')}` : m.senderName}
                    </span>
                    <span className="when">{shortTime(m.createdAt)}</span>
                    <span className="subj">{m.subject}</span>
                    <span className="prev">{m.preview}</span>
                    {box === 'sent' && m.recipients.length > 0 && (
                      <Badge tone={m.recipients.every((r) => r.read) ? 'success' : 'neutral'}>
                        قُرئت {m.recipients.filter((r) => r.read).length}/{m.recipients.length}
                      </Badge>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mail-read card card-pad">
          {open ? (
            <>
              <Button size="sm" variant="ghost" className="mail-back" onClick={() => setParams({ id: null })}>← رجوع للقائمة</Button>
              <Thread key={open} id={open} box={box} onDone={() => setParams({ id: null })} />
            </>
          ) : (
            <Empty icon={<Send />} title="اختر رسالة لقراءتها" />
          )}
        </div>
      </div>
      {compose && <ComposeModal onClose={() => setCompose(false)} />}
    </div>
  );
}

