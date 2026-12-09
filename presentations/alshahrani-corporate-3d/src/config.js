// =====================================================================
// CONFIG — كل ما يُضبط يدوياً: الألوان، أطوال الفصول، الصور، نقاط الإشارة.
// =====================================================================

export const CONFIG = {
  colors: {
    bg: '#050B18',
    navy: '#101820',
    navy2: '#0B1A3D',
    gold: '#A07838',
    gold2: '#C9A45C',
    gold3: '#E3C887',
    ivory: '#F3EEE3',
    holo: '#7CB4FF',
    amber: '#E8A33C',
  },

  pixelRatioMax: 1.75,

  // أطوال الفصول بوحدة vh. الفصل المقسّم له subs: [معرّف، طول].
  // الطول الكلي ≈ 7700vh.
  chapters: [
    { id: 'opening', n: 1, nav: null, vh: 250 },
    { id: 'about', n: 2, nav: 'about', vh: 300 },
    { id: 'entry', n: 2, nav: 'about', vh: 150 },
    { id: 'services', n: 3, nav: 'services', subs: [['intro', 150], ['s0', 280], ['s1', 280], ['s2', 280], ['s3', 280], ['s4', 280]] },
    { id: 'walk', n: 4, nav: 'why', vh: 200 },
    { id: 'why', n: 5, nav: 'why', subs: [['open', 150], ['f0', 140], ['f1', 140], ['f2', 140], ['f3', 140], ['f4', 140], ['today', 500], ['commit', 150]] },
    { id: 'how', n: 6, nav: 'how', subs: [['title', 150], ['st0', 200], ['st1', 200], ['st2', 400], ['st3', 200], ['st4', 200], ['st5', 150]] },
    { id: 'team', n: 7, nav: 'team', subs: [['walk', 150], ['bio', 125], ['edu', 125], ['cred', 125], ['exp', 125], ['areas', 125], ['verify', 125]] },
    { id: 'plans', n: 8, nav: 'plans', subs: [['intro', 200], ['p0', 200], ['p1', 200], ['p2', 200], ['p3', 200]] },
    { id: 'contact', n: 9, nav: 'contact', vh: 350 },
  ],

  // المقدّمان: الصورة من assets/img (man1.webp/png، man2.webp/png).
  // tipUV: موضع طرف الأصابع داخل الصورة (u من اليسار، v من الأسفل) — عدّله يدوياً عند تغيير الصورة.
  // إن غابت صورة man2 يظهر مكانه مجسّم هولوغرامي مؤقت.
  // مجسّمات الأعضاء الجالسين (assets/models/seated1.glb …): هل يشمل المجسّم الكرسي؟
  seated: { height: 1.32, includesChair: true, yawOffset: 0 },
  // مجسّم المحامي (assets/models/lawyer.glb): تدوير إضافي إن كان وجه المجسّم لا يتجه إلى +Z
  lawyerModel: { yawOffset: 0 },
  presenters: [
    { asset: 'man1', tipUV: [0.02, 0.742], height: 1.86 },
    { asset: 'man2', tipUV: [0.02, 0.742], height: 1.84, fallback: 'hologram' },
  ],

  // صور أعضاء المكتب: mohammed.jpg/webp في assets/img. إن غابت يظهر سيلويت أنيق.
  stations: { radius: 11, walkRadius: 4.6, angles: [0, 72, 144, 216, 288] },

  sections: { faq: true, sound: true },

  // رابط البروفايل بعد الرفع (لمعاينة واتساب وتيك توك: og:image يحتاج رابطاً كاملاً).
  siteUrl: '',
};
