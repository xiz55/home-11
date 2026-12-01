# فيديوهات المؤسسة (Remotion)

مشروع [Remotion](https://www.remotion.dev) لإنشاء فيديوهات دعائية لمؤسسة أعمال المنزل للصيانة المنزلية بكود React.

## التشغيل

```bash
cd video
npm install
npm run dev      # يفتح Remotion Studio للمعاينة والتعديل
npm run render   # يصدّر الفيديو إلى out/promo.mp4
npm run still    # يصدّر صورة واحدة إلى out/promo.png
```

في جلسات Claude Code السحابية يوجد Chromium جاهز، فأضف هذا الخيار لأوامر الـ render:

```bash
npx remotion render Promo out/promo.mp4 --browser-executable=/opt/pw-browsers/chromium
```

## الملفات

| الملف | الوظيفة |
| --- | --- |
| `src/Root.tsx` | تعريف الفيديو `Promo` (1080×1920، 30 إطارًا/ث، 10 ثوانٍ) والنصوص الافتراضية |
| `src/Promo.tsx` | المشاهد: المقدمة، الخدمات، مناطق الخدمة وأوقات الدوام، الاتصال |
| `remotion.config.ts` | إعدادات العرض |

لتغيير الاسم أو الخدمات أو المدن أو رقم الجوال عدّل `defaultProps` في `src/Root.tsx`، أو من لوحة Props في Studio.
