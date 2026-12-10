'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BUNDLED_FONT_DIR = path.join(__dirname, '..', '..', 'fonts');
let fontDirCache = null;

// The native font loader needs real files. Inside a packaged exe (pkg) the fonts
// live in a virtual snapshot, so copy them to a cache folder on first use.
function fontDir() {
  if (fontDirCache) return fontDirCache;
  let names = [];
  try { names = fs.readdirSync(BUNDLED_FONT_DIR); } catch { names = []; }

  if (!process.pkg) {
    fontDirCache = BUNDLED_FONT_DIR;
    return fontDirCache;
  }

  const target = process.env.CAFEPRINT_FONT_CACHE || path.join(os.tmpdir(), 'cafeprint-fonts');
  fs.mkdirSync(target, { recursive: true });
  for (const name of names) {
    if (!name.endsWith('.ttf')) continue;
    const dest = path.join(target, name);
    if (!fs.existsSync(dest)) fs.writeFileSync(dest, fs.readFileSync(path.join(BUNDLED_FONT_DIR, name)));
  }
  fontDirCache = target;
  return fontDirCache;
}

let skia;
function getSkia() {
  if (!skia) {
    skia = require('skia-canvas'); // lazy: only needed in image mode
    const dir = fontDir();
    skia.FontLibrary.use('Vazirmatn', [
      path.join(dir, 'Vazirmatn-Regular.ttf'),
      path.join(dir, 'Vazirmatn-Bold.ttf'),
    ]);
  }
  return skia;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const faDigits = (s) => String(s).replace(/\d/g, (d) => FA_DIGITS[d]);
const faNum = (n) => Number(n).toLocaleString('fa-IR', { maximumFractionDigits: 2 });

/** ISO date -> Jalali (e.g. ۱۴۰۵/۰۹/۱۸ ۱۶:۴۰). Any other string is printed as-is (Persian digits). */
function formatDate(s) {
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      const hasTime = /T\d{2}:\d{2}/.test(s) || /\d{2}:\d{2}/.test(s);
      return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        ...(hasTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
      }).format(d).replace(/[,،]\s*/, '  ');
    }
  }
  return faDigits(s);
}

function wrapText(g, text, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = []; let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (!cur || g.measureText(test).width <= maxW) cur = test;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

/**
 * Draws the invoice and returns { rgba, width, height }.
 * Layout is RTL: item name on the right, amounts on the left.
 */
function renderInvoiceBitmap(inv, { widthDots = 576, currency = 'تومان' } = {}) {
  const { Canvas } = getSkia();
  const W = widthDots, M = 10, R = W - M, L = M;
  const items = inv.items;
  const H = 500 + (inv.headerLines || []).length * 50 + items.length * 220;
  const canvas = new Canvas(W, Math.min(H, 20000));
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, canvas.height);
  g.fillStyle = '#000'; g.strokeStyle = '#000';
  g.direction = 'rtl';

  let y = 8;
  const font = (px, bold) => { g.font = `${bold ? 'bold ' : ''}${px}px Vazirmatn`; };
  const text = (s, x, align, px, bold, baseline) => {
    font(px, bold); g.textAlign = align; g.textBaseline = 'top'; g.fillText(s, x, baseline ?? y);
  };
  const rule = (dash = true) => {
    y += 6; g.lineWidth = 2; g.setLineDash(dash ? [8, 5] : []);
    g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke(); y += 10;
  };
  const pair = (right, left, px, bold) => {
    text(right, R, 'right', px, bold); text(left, L, 'left', px, bold); y += Math.round(px * 1.55);
  };

  // ---- header
  if (inv.shopName) { text(inv.shopName, W / 2, 'center', 36, true); y += 56; }
  for (const h of inv.headerLines || []) { text(faDigits(h), W / 2, 'center', 22, false); y += 34; }
  rule();
  if (inv.number || inv.date) {
    const num = inv.number ? `شماره فاکتور: ${faDigits(inv.number)}` : '';
    pair(num, formatDate(inv.date), 22, false);
  }
  if (inv.customer) { text(`مشتری: ${inv.customer}`, R, 'right', 22, false); y += 34; }
  if (inv.customerPhone) { text(`تلفن: ${faDigits(inv.customerPhone)}`, R, 'right', 22, false); y += 34; }
  rule();

  // ---- items
  let subtotal = 0;
  for (const it of items) {
    const lineTotal = it.qty * it.price;
    subtotal += lineTotal;
    const label = inv.hidePrices ? `${faNum(it.qty)} × ` : '';
    font(24, true);
    for (const ln of wrapText(g, label + it.name, W - 2 * M)) { text(ln, R, 'right', 24, true); y += 38; }
    if (!inv.hidePrices) pair(`${faNum(it.qty)} × ${faNum(it.price)}`, faNum(lineTotal), 24, false);
    y += 4;
  }
  rule();

  // ---- totals
  const discount = inv.discount || 0, tax = inv.tax || 0;
  const total = inv.total ?? subtotal - discount + tax;
  if (inv.hidePrices) {
    // barista / kitchen ticket: no money on it
  } else {
    if (discount || tax) pair('جمع اقلام', faNum(subtotal), 24, false);
    if (discount) pair('تخفیف', faNum(discount), 24, false);
    if (tax) pair('مالیات', faNum(tax), 24, false);
    pair('مبلغ قابل پرداخت', `${faNum(total)} ${inv.currency || currency}`, 28, true);
    rule();
  }

  if (inv.footer) { text(inv.footer, W / 2, 'center', 22, false); y += 40; }

  const height = Math.ceil(y + 8);
  const data = g.getImageData(0, 0, W, height).data;
  return { rgba: data, width: W, height, canvas };
}

module.exports = { renderInvoiceBitmap, formatDate, faNum };
