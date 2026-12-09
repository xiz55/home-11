// رابط الجوال/المتصفح: يُنشأ الملف (PDF أو Excel) على جهاز المكتب بنفس ورق المكتب، ثم يُفتح أو يُنزَّل على جهاز المستخدم.
// من صفحة الملف في الآيفون: زر المشاركة ← طباعة (AirPrint) أو «حفظ في الملفات».
import { useState } from 'react';
import { Printer, FileDown } from 'lucide-react';
import { Button, toast } from '../components/ui';

export interface WebFileData {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

/** تُفتح النافذة قبل انتظار الخادم حتى لا يحجبها سفاري، ثم يوضع فيها الملف */
export async function deliverWebFile(get: () => Promise<WebFileData>, mode: 'open' | 'download') {
  let w: Window | null = null;
  if (mode === 'open') {
    w = window.open('', '_blank');
    try {
      w?.document.write('<meta charset="utf-8"><p dir="rtl" style="font:16px system-ui;padding:24px">جارٍ تجهيز الملف…</p>');
    } catch {
      /* ignore */
    }
  }
  try {
    const f = await get();
    const url = URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.mime }));
    if (w && !w.closed) w.location.href = url;
    else {
      const a = document.createElement('a');
      a.href = url;
      a.download = f.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
    return f;
  } catch (e) {
    w?.close();
    throw e;
  }
}

export function WebFileButtons({ get, disabled, printLabel = 'طباعة / فتح PDF', downloadLabel = 'تنزيل PDF' }: { get: () => Promise<WebFileData>; disabled?: boolean; printLabel?: string; downloadLabel?: string }) {
  const [busy, setBusy] = useState('');
  const run = async (mode: 'open' | 'download') => {
    setBusy(mode);
    try {
      await deliverWebFile(get, mode);
      if (mode === 'download') toast.success('نُزّل الملف');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <Button variant="gold" icon={<Printer />} loading={busy === 'open'} disabled={disabled} onClick={() => void run('open')}>{printLabel}</Button>
      <Button icon={<FileDown />} loading={busy === 'download'} disabled={disabled} onClick={() => void run('download')}>{downloadLabel}</Button>
    </>
  );
}
