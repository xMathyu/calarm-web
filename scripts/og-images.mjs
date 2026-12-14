// Draws the link-preview image (og:image) of every language into public/og/<lang>.png.
//
//   node scripts/og-images.mjs
//
// Each card is an HTML page rendered by headless Chrome at 1200×630, so it uses
// the site's own fonts (Nunito, Inter) and app icon. Run it again after changing
// the headline in src/i18n/landing.ts, and rename the files (or add `?v=`) if the
// previews must refresh on Discord, WhatsApp, etc.: they cache images by URL.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const outDir = join(root, 'public', 'og');

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => p && existsSync(p));
if (!chrome) throw new Error('Chrome not found: set CHROME_PATH.');

const file = (p) => pathToFileURL(join(root, p)).href;
const nunito = file('node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2');
const nunitoExt = file('node_modules/@fontsource-variable/nunito/files/nunito-latin-ext-wght-normal.woff2');
const inter = file('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');
const icon = file('public/assets/app-icon.png');

/** Headline as on the home page (hero.h1a / hero.h1b), then three short claims. */
const copy = {
  es: ['Las alarmas que', 'no te dejan olvidar.', ['Suena aunque el iPhone esté en silencio', 'Gratis', 'Sin anuncios']],
  en: ['The alarms that', 'never let you forget.', ['Rings even on silent', 'Free', 'No ads']],
  pt: ['Os alarmes que', 'não te deixam esquecer.', ['Toca mesmo no silencioso', 'Grátis', 'Sem anúncios']],
  de: ['Die Wecker, die dich', 'nichts vergessen lassen.', ['Klingelt auch im Stummmodus', 'Kostenlos', 'Ohne Werbung']],
};

const page = (a, b, chips) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:N;src:url(${nunito}) format('woff2');font-weight:200 1000;unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:N;src:url(${nunitoExt}) format('woff2');font-weight:200 1000;unicode-range:U+0100-02AF,U+1E00-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:I;src:url(${inter}) format('woff2');font-weight:100 900}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1200px;height:630px;overflow:hidden;background:#0b0807}
body{position:relative;font-family:I,sans-serif;color:#fff7f2;display:flex;flex-direction:column;align-items:center;justify-content:center;
 background:
  radial-gradient(55% 60% at 50% 0%, rgba(255,106,43,.34), transparent 70%),
  radial-gradient(40% 50% at 100% 100%, rgba(255,154,94,.10), transparent 70%),
  radial-gradient(40% 50% at 0% 100%, rgba(225,69,106,.08), transparent 70%),
  #0b0807}
body::after{content:"";position:absolute;inset:0;pointer-events:none;
 background-image:radial-gradient(rgba(255,255,255,.05) 1px, transparent 1px);background-size:22px 22px;
 -webkit-mask-image:radial-gradient(70% 80% at 50% 40%, #000, transparent 85%)}
.lock{display:flex;align-items:center;gap:22px;margin-bottom:38px;position:relative;z-index:1}
.lock img{width:104px;height:104px;border-radius:24px;box-shadow:0 18px 50px rgba(241,104,38,.45),0 0 0 1px rgba(255,255,255,.10)}
.lock span{font-family:N;font-weight:900;font-size:64px;letter-spacing:-.03em}
h1{font-family:N;font-weight:900;font-size:${Math.max(a.length, b.length) <= 21 ? 84 : 76}px;line-height:1.02;letter-spacing:-.035em;text-align:center;position:relative;z-index:1}
.g{background:linear-gradient(100deg,#ffb07a 0%,#ff6a2b 55%,#ee4e1b 100%);-webkit-background-clip:text;background-clip:text;color:transparent;padding-bottom:.08em}
.chips{display:flex;gap:12px;margin-top:40px;position:relative;z-index:1}
.chip{font-weight:600;font-size:23px;color:#e9ddd6;padding:11px 22px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12)}
.chip:first-child{color:#ffb489;background:rgba(241,104,38,.14);border-color:rgba(255,138,76,.35)}
</style></head><body>
<div class="lock"><img src="${icon}"><span>Calarmi</span></div>
<h1>${a}<br><span class="g">${b}</span></h1>
<div class="chips">${chips.map((c) => `<div class="chip">${c}</div>`).join('')}</div>
</body></html>`;

mkdirSync(outDir, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'calarmi-og-'));
try {
  for (const [lang, [a, b, chips]] of Object.entries(copy)) {
    const html = join(work, `${lang}.html`);
    writeFileSync(html, page(a, b, chips));
    const png = join(outDir, `${lang}.png`);
    execFileSync(chrome, [
      '--headless=new',
      `--user-data-dir=${join(work, 'profile')}`,
      '--no-first-run',
      '--disable-gpu',
      '--hide-scrollbars',
      '--allow-file-access-from-files',
      '--window-size=1200,630',
      `--screenshot=${png}`,
      pathToFileURL(html).href,
    ], { stdio: 'ignore' });
    console.log(`public/og/${lang}.png`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
