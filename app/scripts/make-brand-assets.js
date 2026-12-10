/**
 * Renders the Android launcher icons + native splash images from resources/logo-mark.svg.
 *
 *   npm i --no-save puppeteer-core     (uses your installed Google Chrome, no download)
 *   node scripts/make-brand-assets.js
 *
 * Set CHROME_PATH if Chrome is not in the default Windows location.
 */
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

const root = path.join(__dirname, '..');
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
const mark = fs.readFileSync(path.join(root, 'resources', 'logo-mark.svg'), 'utf8');
const BG = '#111827';
const ICON_BG = '#ffffff'; // launcher icon: navy pin on white, like the brand artwork
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

/** Mark sized by height (px), centred on a w×h canvas. */
const page = (w, h, body, bg = 'transparent') => `<!doctype html><html><head><style>
  html,body{margin:0;width:${w}px;height:${h}px;background:${bg};overflow:hidden}
  body{display:flex;align-items:center;justify-content:center;font-family:'Segoe UI',Roboto,Arial,sans-serif}
  svg{display:block}
</style></head><body>${body}</body></html>`;
const markAt = (hPx) => mark.replace('<svg ', `<svg style="height:${hPx}px;width:${hPx * 0.8}px" `);

async function render(browser, file, w, h, html) {
  const p = await browser.newPage();
  await p.setViewport({ width: w, height: h });
  await p.setContent(html, { waitUntil: 'load' });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await p.screenshot({ path: file, omitBackground: true });
  await p.close();
}

function splashHtml(w, h) {
  const s = Math.min(w, h);
  const m = Math.round(s * 0.34);
  return page(
    w,
    h,
    `<div style="text-align:center">
      <div style="display:flex;justify-content:center">${markAt(m)}</div>
      <div style="margin-top:${s * 0.04}px;font-weight:900;font-size:${s * 0.11}px;letter-spacing:-1px;line-height:1">
        <span style="color:#fff">Offer</span><span style="color:#FACC15">Gari</span>
      </div>
      <div style="margin-top:${s * 0.025}px;color:#9CA3AF;font-weight:700;font-size:${s * 0.032}px;letter-spacing:${s * 0.006}px">YOUR ROUTE • YOUR FARE</div>
    </div>`,
    BG
  );
}

const pngSize = (f) => {
  const b = fs.readFileSync(f);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
  try {
    for (const [d, k] of Object.entries(DENSITIES)) {
      const dir = path.join(res, `mipmap-${d}`);
      // Legacy launcher icons (pre-Android 8): 48dp
      const L = Math.round(48 * k);
      const legacy = (radius) =>
        page(L, L, `<div style="width:${L}px;height:${L}px;border-radius:${radius};background:${ICON_BG};display:flex;align-items:center;justify-content:center">${markAt(Math.round(L * 0.74))}</div>`);
      await render(browser, path.join(dir, 'ic_launcher.png'), L, L, legacy('22%'));
      await render(browser, path.join(dir, 'ic_launcher_round.png'), L, L, legacy('50%'));
      // Adaptive foreground (Android 8+): 108dp canvas, art kept inside the 66dp safe circle
      const A = Math.round(108 * k);
      await render(browser, path.join(dir, 'ic_launcher_foreground.png'), A, A, page(A, A, markAt(Math.round(58 * k))));
    }

    // Native splash images: keep every existing file's size, just redraw it
    for (const dir of fs.readdirSync(res).filter((n) => n.startsWith('drawable'))) {
      const f = path.join(res, dir, 'splash.png');
      if (!fs.existsSync(f)) continue;
      const [w, h] = pngSize(f);
      await render(browser, f, w, h, splashHtml(w, h));
    }

    // Brand previews for docs / Play Store listing
    await render(browser, path.join(root, 'resources', 'icon-512.png'), 512, 512,
      page(512, 512, `<div style="width:512px;height:512px;background:${ICON_BG};display:flex;align-items:center;justify-content:center">${markAt(380)}</div>`));
  } finally {
    await browser.close();
  }

  fs.writeFileSync(
    path.join(res, 'values', 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${ICON_BG}</color>\n</resources>\n`
  );
  console.log('Brand assets generated.');
})();
