// تفقيط المبالغ بالعربية: 50000 هللة ← «خمسمائة ريال سعودي لا غير»
const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

function under1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]);
  if (r) {
    if (r < 20) parts.push(ONES[r]);
    else {
      const o = r % 10;
      parts.push(o ? `${ONES[o]} و${TENS[Math.floor(r / 10)]}` : TENS[Math.floor(r / 10)]);
    }
  }
  return parts.join(' و');
}

const SCALES: [number, string, string, string, string][] = [
  // [القيمة، مفرد، مثنى، جمع (3-10)، مفرد منصوب (11+)]
  [1_000_000_000, 'مليار', 'ملياران', 'مليارات', 'مليار'],
  [1_000_000, 'مليون', 'مليونان', 'ملايين', 'مليون'],
  [1_000, 'ألف', 'ألفان', 'آلاف', 'ألف'],
];

export function numberToArabicWords(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return 'صفر';
  const parts: string[] = [];
  let rest = n;
  for (const [v, one, two, few, many] of SCALES) {
    const q = Math.floor(rest / v);
    rest %= v;
    if (!q) continue;
    if (q === 1) parts.push(one);
    else if (q === 2) parts.push(two);
    else if (q <= 10) parts.push(`${under1000(q)} ${few}`);
    else parts.push(`${under1000(q)} ${many}`);
  }
  if (rest) parts.push(under1000(rest));
  return parts.join(' و');
}

/** المبلغ بالهللات ← نص عربي بصيغة السندات المعتادة: «فقط خمسمائة ريال سعودي لا غير» */
export function amountToArabicWords(halalas: number): string {
  const riyals = Math.floor(halalas / 100);
  const hal = Math.round(halalas % 100);
  const r = riyals === 1 ? 'ريال سعودي واحد' : riyals === 2 ? 'ريالان سعوديان' : riyals ? `${numberToArabicWords(riyals)} ريال سعودي` : '';
  const h = hal === 1 ? 'هللة واحدة' : hal === 2 ? 'هللتان' : hal ? `${numberToArabicWords(hal)} هللة` : '';
  return `فقط ${[r, h].filter(Boolean).join(' و') || 'صفر ريال'} لا غير`;
}
