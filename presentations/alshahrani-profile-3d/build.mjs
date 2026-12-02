// يبني البروفايل ملفًا واحدًا مستقلًا: dist/index.html (الكود والخط والشعار مضمّنة)
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';

const dataUri = (path, mime) => `data:${mime};base64,${readFileSync(path).toString('base64')}`;
const emblem = dataUri('assets/emblem.png', 'image/png');
const favicon = dataUri('assets/favicon.png', 'image/png');

const result = await build({
  entryPoints: ['src/profile.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  legalComments: 'eof',
  write: false,
});
const js = result.outputFiles[0].text.replace('"__EMBLEM__"', JSON.stringify(emblem)).replaceAll('</script', '<\\/script');

const ranges = {
  arabic: 'U+0600-06FF, U+0750-077F, U+FB50-FDFF, U+FE70-FEFF, U+200C-200E',
  latin: 'U+0000-00FF, U+2000-206F, U+20AC',
};
const fonts = readdirSync('assets/fonts')
  .filter((f) => f.endsWith('.woff2'))
  .map((f) => {
    const [, sub, weight] = f.match(/-(arabic|latin)-(\d+)-normal/);
    return `@font-face { font-family: 'Plex Arabic'; font-weight: ${weight}; font-display: swap; src: url('${dataUri('assets/fonts/' + f, 'font/woff2')}') format('woff2'); unicode-range: ${ranges[sub]}; }`;
  })
  .join('\n');

const html = readFileSync('src/index.html', 'utf8')
  .replace('__FONTS__', fonts)
  .replace('__FAVICON__', favicon)
  .replaceAll('__EMBLEM__', emblem)
  .replace('__BUNDLE__', () => js);

mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html);
console.log(`dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
