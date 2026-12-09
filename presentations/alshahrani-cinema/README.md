# بروفايل الشهراني — النسخة السينمائية

المشاهد مصمّمة ومصوّرة في Blender بمحرك Cycles، وهو محرك يحاكي الإضاءة الحقيقية. تتحرك المشاهد مع التمرير، وفوقها واجهة HTML.

## المجلدات
- `scene/` سكربتات Blender التي تبني المشاهد:
  - `lobby` الاستقبال
  - `office` مكتب المحامي
  - `meeting` قاعة الاجتماعات (دوران ٣٦٠°)
  - `office MODE=window` إطلالة النافذة
- `assets/frames/<shot>/NNN.webp` الإطارات الجاهزة.
- `src/` الواجهة:
  - `render.js` أقسام الصفحة
  - `app.js` مشغّل اللقطات والتفاعل
  - `style.css` التصميم
- المحتوى يُقرأ من `../alshahrani-corporate-3d/src/content.js`.

## إعادة تصدير المشاهد
```
pip install bpy==5.3.1          # داخل venv بايثون 3.13
S=20 RX=1280 RY=720 N=48 OUTDIR=seq/lobby python scene/lobby.py
```

## البناء
```
npm i
SEQ=/path/to/seq node build.mjs   # يحوّل الإطارات إلى WebP ثم يبني dist/
node build.mjs                    # يبني من assets/frames مباشرة
```

## الإخراج
الناتج في `dist/` وهو موقع ثابت. ارفعه كما هو على أي استضافة.
لفتح النسخة الإنجليزية مباشرة: `?lang=en`
