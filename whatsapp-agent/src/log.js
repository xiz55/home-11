// سجل التشغيل: أحداث تقنية فقط (نوع الحدث، نجاح/فشل، أعداد). لا أسماء عملاء ولا نصوص رسائل ولا أرقام كاملة.
import pino from 'pino';

export function makeLogger(level = 'info') {
  return pino({
    level,
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
    // حماية إضافية: أي حقل بهذه الأسماء يُخفى حتى لو مُرر خطأً
    redact: { paths: ['text', 'message', 'content', 'body', 'name', 'phone', 'payload', '*.text', '*.content', '*.name', '*.phone', 'key', 'token'], censor: '[مخفي]' },
  });
}

/** يخفي الرقم في السجل: 9665•••••01 */
export const maskPhone = (p) => (p ? `${String(p).slice(0, 4)}•••••${String(p).slice(-2)}` : '');
