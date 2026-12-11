// قائمة «⋮» في آخر كل صف: تعديل / حذف (الحذف لصاحب المكتب فقط وبعد تأكيد).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical, Pencil, Trash2 } from 'lucide-react';
import { confirmAsync, toast } from './ui';
import { api, invalidate } from '../lib/api';
import { useSession } from '../lib/session';

export type DeletableType = RecordType | 'income' | 'user';
type RecordType =
  | 'client' | 'case' | 'contract' | 'consultation' | 'meeting' | 'task' | 'poa' | 'payment' | 'expense' | 'hearing' | 'judgment' | 'memo'
  | 'deadline' | 'note' | 'communication' | 'evidence' | 'document' | 'feeItem' | 'adjustment' | 'serviceTxn' | 'opinion' | 'stage' | 'party' | 'thread' | 'hearingRequest';
const WHAT: Record<DeletableType, string> = {
  client: 'العميل', case: 'القضية', contract: 'العقد', consultation: 'الاستشارة', meeting: 'الاجتماع', task: 'المهمة', poa: 'الوكالة',
  payment: 'الدفعة', expense: 'المصروف', hearing: 'الجلسة', judgment: 'الحكم', memo: 'المذكرة', deadline: 'الموعد النظامي', note: 'الملاحظة',
  communication: 'المراسلة', evidence: 'الدليل', document: 'المستند', feeItem: 'البند', adjustment: 'التسوية', serviceTxn: 'المبلغ',
  opinion: 'الرأي المكتوب', stage: 'المرحلة', party: 'الطرف', thread: 'المحادثة', hearingRequest: 'الطلب', income: 'القيد', user: 'الحساب',
};

export function RowMenu({ type, id, name, onEdit, onDeleted, onDelete, note }: { type: DeletableType; id: string; name: string; onEdit?: () => void; onDeleted?: () => void; /** حذف مخصص (يتيح الحذف لغير صاحب المكتب حسب صلاحيته) */ onDelete?: () => Promise<void>; /** توضيح إضافي في رسالة التأكيد */ note?: string }) {
  const { isOwner } = useSession();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const at = btn.current?.getBoundingClientRect();
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'mousedown' && (menu.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node))) return;
      // التمرير يغلق القائمة فقط إن تحرّك الزر فعلًا (لا عند حدث تمرير متأخر لا يغيّر مكانه)
      if (e.type === 'scroll' && at && btn.current) {
        const now = btn.current.getBoundingClientRect();
        if (Math.abs(now.top - at.top) < 2 && Math.abs(now.left - at.left) < 2) return;
      }
      setPos(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    (menu.current?.querySelector('button') as HTMLButtonElement | null)?.focus();
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [pos]);
  const canDelete = isOwner || !!onDelete;
  if (!onEdit && !canDelete) return null;
  const remove = async () => {
    setPos(null);
    const ok = await confirmAsync({
      title: `حذف ${WHAT[type]}`,
      message: `هل تريد حذف ${WHAT[type]} «${name}» نهائيًا؟ لا يمكن التراجع عن الحذف.${note ? ' ' + note : ''}`,
      confirmLabel: 'نعم، احذف',
      danger: true,
    });
    if (!ok) return;
    try {
      if (onDelete) await onDelete();
      else {
        try {
          await api('records.delete', { type: type as RecordType, id });
        } catch (e) {
          const x = e as { code?: string; message?: string; extra?: { forceable?: boolean; deps?: string } };
          if (x.code !== 'CONFLICT' || !x.extra?.forceable) throw e;
          const all = await confirmAsync({
            title: `حذف ${WHAT[type]} مع كل ما يرتبط به`,
            message: `${WHAT[type]} «${name}» مرتبط بـ: ${x.extra.deps ?? ''}. هل تريد حذفه نهائيًا مع كل هذه السجلات المرتبطة؟ لا يمكن التراجع (تبقى في النسخ الاحتياطية السابقة فقط).`,
            confirmLabel: 'نعم، احذف الكل',
            danger: true,
          });
          if (!all) return;
          await api('records.delete', { type: type as RecordType, id, force: true });
        }
      }
      toast.success(`حُذف ${WHAT[type]}`);
      invalidate();
      onDeleted?.();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <span className="row-menu" onClick={(e) => e.stopPropagation()}>
      <button
        ref={btn}
        className="row-menu-btn"
        aria-label="خيارات"
        title={`خيارات: ${name}`}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        onClick={() => {
          if (pos) return setPos(null);
          const r = btn.current!.getBoundingClientRect();
          // القائمة تحت الزر، وتُرفع فوقه إن لم يتسع المكان في الأسفل
          const h = canDelete && onEdit ? 96 : 52;
          setPos({ top: r.bottom + h + 8 > window.innerHeight ? r.top - h - 4 : r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 168)) });
        }}
      >
        <MoreVertical size={20} />
      </button>
      {pos &&
        createPortal(
          <div className="menu row-menu-pop" role="menu" ref={menu} style={{ top: pos.top, left: pos.left }} onClick={(e) => e.stopPropagation()}>
            {onEdit && (
              <button role="menuitem" onClick={() => { setPos(null); onEdit(); }}>
                <Pencil /> تعديل
              </button>
            )}
            {canDelete && (
              <button role="menuitem" className="danger" onClick={() => void remove()}>
                <Trash2 /> حذف
              </button>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}

/** عمود القائمة في آخر الجدول */
export function menuColumn<T>(render: (r: T) => ReactNode) {
  return { key: '__menu', header: '', render, className: 'col-menu' };
}
