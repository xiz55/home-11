// فتح نموذج التعديل من القوائم مباشرة: يحمّل السجل كاملًا ثم يعرض نموذجه المعتاد.
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { ErrorBox, Loading, Modal } from '../components/ui';
import { ClientForm, CaseForm } from './clientCase';
import { ConsultationForm, MeetingForm } from './appointments';

function Wait({ error, onClose, retry }: { error: unknown; onClose: () => void; retry: () => void }) {
  return (
    <Modal title="تحميل" size="narrow" onClose={onClose}>
      {error ? <ErrorBox error={error as never} onRetry={retry} /> : <Loading />}
    </Modal>
  );
}

export function EditRecord({ type, id, onClose }: { type: 'client' | 'case' | 'consultation' | 'meeting'; id: string; onClose: () => void }) {
  const q = useApi(
    () => (type === 'client' ? api('clients.get', { id }) : type === 'case' ? api('cases.get', { id }) : type === 'consultation' ? api('consultations.get', { id }) : api('meetings.get', { id })) as Promise<any>,
    [type, id],
  );
  if (!q.data) return <Wait error={q.error} onClose={onClose} retry={q.reload} />;
  if (type === 'client') return <ClientForm initial={q.data.client} onClose={onClose} />;
  if (type === 'case') return <CaseForm initial={q.data.case} onClose={onClose} />;
  if (type === 'consultation') return <ConsultationForm initial={q.data.consultation} onClose={onClose} />;
  return <MeetingForm initial={q.data.meeting} onClose={onClose} />;
}
