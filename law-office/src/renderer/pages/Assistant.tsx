// «مساعدك الشخصي» (الشاشة الرئيسية) و«وكيل ذكاء» (القائمة الجانبية): Claude باشتراك صاحب المكتب داخل نافذة البرنامج.
// المحتوى نفسه تعرضه العملية الرئيسية في جلسة منفصلة معزولة؛ هذه الصفحة تحدد مكانه ومقاسه فقط.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Maximize2, MessageSquarePlus, Info, X, RotateCcw } from 'lucide-react';
import { Button, toast } from '../components/ui';
import { useSession } from '../lib/session';
import defaultAvatar from '../assets/avatars/lawyer.svg';

export function useAssistantAvailable() {
  const { isOwner } = useSession();
  return !!window.lawAssistant && isOwner;
}

/** يربط عنصرًا في الصفحة بمكان عرض Claude: يتبع مقاسه وموقعه، ويُخفى عند القفل أو المغادرة. */
function useAssistantHost(ref: RefObject<HTMLElement | null>, active: boolean) {
  const { state } = useSession();
  const locked = !!state?.locked;
  useEffect(() => {
    const a = window.lawAssistant;
    const el = ref.current;
    if (!a || !el || !active || locked) {
      a?.hide();
      return;
    }
    let last = '';
    const send = () => {
      const r = el.getBoundingClientRect();
      const key = [r.left, r.top, r.width, r.height].map(Math.round).join(',');
      if (key === last) return;
      last = key;
      a.show({ x: r.left, y: r.top, width: r.width, height: r.height });
    };
    send();
    const ro = new ResizeObserver(send);
    ro.observe(el);
    window.addEventListener('resize', send);
    // يتابع تغيّر الموضع دون تغيّر المقاس (مثل طي القائمة الجانبية)
    const t = window.setInterval(send, 400);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', send);
      window.clearInterval(t);
      a.hide();
    };
  }, [ref, active, locked]);
}

// صورة المساعد مشتركة بين كل المواضع
let avatarCache: string | null | undefined;
const avatarSubs = new Set<(u: string | null) => void>();
function setAvatar(u: string | null) {
  avatarCache = u;
  avatarSubs.forEach((f) => f(u));
}
function useAvatar() {
  const [url, setUrl] = useState<string | null>(avatarCache ?? null);
  useEffect(() => {
    avatarSubs.add(setUrl);
    if (avatarCache === undefined) void window.lawAssistant?.avatar().then((u) => setAvatar(u ?? null));
    return () => void avatarSubs.delete(setUrl);
  }, []);
  return url;
}

export function AssistantAvatar({ size = 56, online = true }: { size?: number; online?: boolean }) {
  const url = useAvatar();
  return (
    <span className="assistant-avatar" style={{ width: size, height: size }}>
      <img src={url ?? defaultAvatar} alt="" draggable={false} />
      {online && <span className="dot" aria-hidden />}
    </span>
  );
}

function AvatarActions() {
  const url = useAvatar();
  const pick = async () => {
    try {
      const u = await window.lawAssistant!.pickAvatar();
      setAvatar(u);
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <>
      <Button size="sm" variant="ghost" icon={<Camera />} onClick={() => void pick()} title="الصورة تُحفظ في هذا الجهاز فقط">
        {url ? 'تغيير الصورة' : 'إضافة صورتك'}
      </Button>
      {url && (
        <Button size="sm" variant="ghost" icon={<RotateCcw />} aria-label="الصورة الافتراضية" title="الصورة الافتراضية" onClick={() => void window.lawAssistant!.resetAvatar().then(() => setAvatar(null))} />
      )}
    </>
  );
}

function ConnectorHint({ onClose }: { onClose?: () => void }) {
  const navigate = useNavigate();
  return (
    <div className="assistant-hint">
      <Info size={18} />
      <div>
        <b>البحث في مستندات المكتب:</b> أنشئ «رمز تكامل» يسمح بنصوص المستندات، ثم أضفه مرة واحدة في Claude من: الإعدادات ← الموصلات ← إضافة موصل مخصص.{' '}
        <a href="#" onClick={(e) => (e.preventDefault(), navigate('/settings?tab=integration'))}>فتح إعدادات الربط</a>
        <br />
        للأنظمة السعودية اطلب منه البحث، مثل: «ابحث لي في نظام المعاملات المدنية عن أحكام التعويض».
      </div>
      {onClose && <button className="x" aria-label="إخفاء" onClick={onClose}><X size={16} /></button>}
    </div>
  );
}

/** بطاقة الشاشة الرئيسية + اللوحة الجانبية */
export function AssistantLauncher() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const host = useRef<HTMLDivElement>(null);
  useAssistantHost(host, open);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <button className="assistant-card" onClick={() => setOpen(true)} data-testid="assistant-open">
        <AssistantAvatar size={64} />
        <span className="txt">
          <b>مساعدك الشخصي</b>
          <span>اسألني عن الأنظمة أو مستندات المكتب</span>
        </span>
      </button>
      {open && (
        <aside className="assistant-drawer" role="dialog" aria-label="مساعدك الشخصي">
          <header>
            <AssistantAvatar size={40} />
            <div className="t">
              <b>مساعدك الشخصي</b>
              <span>Claude</span>
            </div>
            <Button size="sm" variant="ghost" icon={<MessageSquarePlus />} aria-label="محادثة جديدة" title="محادثة جديدة" onClick={() => window.lawAssistant?.home()} />
            <Button size="sm" variant="ghost" icon={<Maximize2 />} aria-label="فتح في صفحة كاملة" title="فتح في صفحة كاملة" onClick={() => navigate('/assistant')} />
            <Button size="sm" variant="ghost" icon={<X />} aria-label="إغلاق" onClick={() => setOpen(false)} />
          </header>
          <div className="assistant-host" ref={host} data-testid="assistant-host" />
        </aside>
      )}
    </>
  );
}

/** صفحة «وكيل ذكاء» */
export function AssistantPage() {
  const ok = useAssistantAvailable();
  const host = useRef<HTMLDivElement>(null);
  const [hint, setHint] = useState(() => {
    try {
      return localStorage.getItem('assistant.hint') !== 'hidden';
    } catch {
      return true;
    }
  });
  useAssistantHost(host, ok);
  if (!ok)
    return (
      <div className="card card-pad">
        <h2>وكيل ذكاء</h2>
        <p className="muted">متاح لصاحب المكتب في برنامج الحاسب (ويندوز والماك). على الآيفون استخدم تطبيق Claude.</p>
      </div>
    );
  return (
    <div className="assistant-page">
      <div className="page-head" style={{ marginBottom: 12 }}>
        <div className="row" style={{ gap: 12 }}>
          <AssistantAvatar size={48} />
          <div>
            <h1>وكيل ذكاء</h1>
            <div className="sub">Claude باشتراكك — تسجيل الدخول مرة واحدة ويبقى محفوظًا في هذا الجهاز</div>
          </div>
        </div>
        <div className="row">
          <AvatarActions />
          <Button icon={<MessageSquarePlus />} onClick={() => window.lawAssistant?.home()}>محادثة جديدة</Button>
        </div>
      </div>
      {hint && (
        <ConnectorHint
          onClose={() => {
            setHint(false);
            try {
              localStorage.setItem('assistant.hint', 'hidden');
            } catch {
              /* */
            }
          }}
        />
      )}
      <div className="assistant-host page" ref={host} data-testid="assistant-host" />
    </div>
  );
}
