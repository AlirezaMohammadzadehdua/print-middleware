'use strict';
const { Receipt } = require('./escpos');
const { toRasterCommands } = require('./render/raster');

class ValidationError extends Error {}

function validate(inv) {
  if (!inv || typeof inv !== 'object') throw new ValidationError('Body must be a JSON object');
  if (!Array.isArray(inv.items) || inv.items.length === 0) throw new ValidationError('items must be a non-empty array');
  inv.items.forEach((it, i) => {
    if (typeof it.name !== 'string' || !it.name) throw new ValidationError(`items[${i}].name is required`);
    if (!Number.isFinite(it.qty) || it.qty <= 0) throw new ValidationError(`items[${i}].qty must be a positive number`);
    if (!Number.isFinite(it.price) || it.price < 0) throw new ValidationError(`items[${i}].price must be a number >= 0`);
  });
}

// ---------------------------------------------------------------- text mode (ASCII only)
const money = (n) => Number(n).toFixed(2);

function renderInvoiceText(inv, { cols = 42 } = {}) {
  const r = new Receipt().init();
  const hr = '-'.repeat(cols);
  const row = (l, rt) => {
    const room = Math.max(1, cols - rt.length - 1);
    const left = l.slice(0, room);
    r.line(left + ' '.repeat(Math.max(1, cols - left.length - rt.length)) + rt);
  };
  r.align('c');
  if (inv.shopName) r.bold(true).size(2, 2).line(inv.shopName).size(1, 1).bold(false);
  (inv.headerLines || []).forEach((l) => r.line(l));
  if (inv.date) r.line(inv.date);
  r.line(hr).align('l');
  if (inv.number) r.line(`Invoice: ${inv.number}`).line(hr);
  let subtotal = 0;
  for (const it of inv.items) {
    const lineTotal = it.qty * it.price; subtotal += lineTotal;
    r.line(it.name.slice(0, cols));
    row(`  ${it.qty} x ${money(it.price)}`, money(lineTotal));
  }
  r.line(hr);
  const discount = inv.discount || 0, tax = inv.tax || 0;
  const total = inv.total ?? subtotal - discount + tax;
  if (discount || tax) row('Subtotal', money(subtotal));
  if (discount) row('Discount', '-' + money(discount));
  if (tax) row('Tax', money(tax));
  r.bold(true); row('TOTAL', money(total)); r.bold(false);
  r.line(hr).align('c');
  if (inv.barcode) r.barcode128(inv.barcode).raw(0x0a);
  if (inv.footer) r.line(inv.footer);
  if (inv.cut !== false) r.cut();
  const warnings = [];
  if (r.replacedChars) warnings.push(`${r.replacedChars} non-ASCII character(s) replaced with '?' (text mode is ASCII only; use RENDER_MODE=image for Persian)`);
  return { data: r.build(), warnings };
}

// ---------------------------------------------------------------- image mode (Persian)
function renderInvoiceImage(inv, { widthDots = 576, threshold = 140, currency } = {}) {
  const { renderInvoiceBitmap } = require('./render/invoiceImage'); // lazy
  const { rgba, width, height } = renderInvoiceBitmap(inv, { widthDots, currency });
  const r = new Receipt().init().align('c')
    .buf(toRasterCommands(rgba, width, height, { threshold }));
  if (inv.barcode) r.raw(0x0a).barcode128(inv.barcode).raw(0x0a);
  if (inv.cut !== false) r.cut();
  return { data: r.build(), warnings: [] };
}

async function renderInvoice(inv, opts = {}) {
  validate(inv);
  return opts.mode === 'text' ? renderInvoiceText(inv, opts) : renderInvoiceImage(inv, opts);
}

async function renderTest(opts = {}) {
  const sample = {
    shopName: 'کافه سودآد', headerLines: ['میز ۳', 'تلفن: ۰۲۱-۰۰۰۰۰۰۰۰'],
    date: new Date().toISOString().slice(0, 16), number: '14050918001',
    items: [
      { name: 'اسپرسو ۷۰/۳۰', qty: 2, price: 45000 },
      { name: 'لاته کارامل', qty: 1, price: 55000 },
      { name: 'چای کرک', qty: 1, price: 55000 },
    ],
    footer: 'با تشکر از انتخاب شما',
  };
  if (opts.mode === 'text') Object.assign(sample, { shopName: 'TEST SHOP', headerLines: ['Tel: 021-00000000'], items: [{ name: 'Item A', qty: 2, price: 10 }], footer: 'Thank you!' });
  return renderInvoice(sample, opts);
}

module.exports = { renderInvoice, renderTest, ValidationError };
