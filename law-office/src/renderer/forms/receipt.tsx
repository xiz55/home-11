// معاينة سند الاستلام وطباعته (نسختان: للعميل وللمكتب) على ورق المكتب.
import { useNavigate } from 'react-router-dom';
import { Printer, FileDown } from 'lucide-react';
import { Alert, Button, ErrorBox, Loading, Modal, toast } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import { isWeb } from '../lib/platform';
import { WebFileButtons } from '../lib/webfile';
import { useState } from 'react';

export function ReceiptModal({ paymentId, onClose }: { paymentId: string; onClose: () => void }) {
  const q = useApi(() => api('receipts.preview', { id: paymentId }), [paymentId]);
  const { isOwner } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState('');
  const run = async (action: 'print' | 'pdf') => {
    setBusy(action);
    try {
      const r = await api('receipts.output', { id: paymentId, action });
      if (r.saved) toast.success(action === 'print' ? 'أُرسل السند للطابعة' : 'حُفظ السند PDF');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  return (
    <Modal
      title={`سند استلام${q.data?.no ? ` — ${q.data.no}` : ''}`}
      size="wide"
      onClose={onClose}
      footer={
        <>
          {isWeb() ? (
            <WebFileButtons disabled={!q.data} get={() => api('webFile.receipt', { id: paymentId })} />
          ) : (
            <>
              <Button variant="gold" icon={<Printer />} loading={busy === 'print'} disabled={!q.data} onClick={() => void run('print')}>طباعة (نسختان)</Button>
              <Button icon={<FileDown />} loading={busy === 'pdf'} disabled={!q.data} onClick={() => void run('pdf')}>حفظ PDF</Button>
            </>
          )}
          <Button variant="ghost" onClick={onClose}>إغلاق</Button>
        </>
      }
    >
      {q.error ? (
        <ErrorBox error={q.error} onRetry={q.reload} />
      ) : !q.data ? (
        <Loading />
      ) : (
        <div className="stack g2">
          {!q.data.hasLetterhead && (
            <Alert tone="warning">
              لم يُرفع ورق المكتب بعد، فيظهر السند بترويسة بسيطة.{' '}
              {isOwner && <a href="#" onClick={(e) => (e.preventDefault(), onClose(), navigate('/settings?tab=office'))}>ارفع ورق المكتب من الإعدادات</a>}
            </Alert>
          )}
          {isWeb() && <Alert tone="info">«طباعة / فتح PDF» يفتح السند في صفحة جديدة: من زر المشاركة اختر «طباعة» أو «حفظ في الملفات».</Alert>}
          <div className="receipt-preview">
            <iframe title="معاينة سند الاستلام" sandbox="" srcDoc={q.data.html!} />
          </div>
          <div className="help">الصفحة الأولى نسخة العميل، والثانية نسخة المكتب. وقّع واختم في المكان المخصص.</div>
        </div>
      )}
    </Modal>
  );
}
