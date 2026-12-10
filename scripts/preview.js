'use strict';
// Renders a sample (or given JSON file) invoice to preview.png so you can check the layout without a printer.
const fs = require('node:fs');
const { renderInvoiceBitmap } = require('../src/render/invoiceImage');
const { renderTest } = require('../src/invoice');
(async () => {
  const file = process.argv[2];
  const inv = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {
        shopName: 'کافه سودآد', headerLines: ['میز ۳'], date: '2026-12-09T16:40', number: '14050918001',
    items: [
      { name: 'اسپرسو ۷۰/۳۰', qty: 2, price: 45000 },
      { name: 'لاته کارامل', qty: 1, price: 55000 },
      { name: 'چای کرک', qty: 1, price: 55000 },
    ],
    tax: 0, footer: 'با تشکر از انتخاب شما',
  };
  const w = Number(process.env.PAPER_DOTS || 576);
  const { canvas, height } = renderInvoiceBitmap(inv, { widthDots: w });
  // crop to used height
  const { Canvas } = require('skia-canvas');
  const out = new Canvas(w, height); out.getContext('2d').drawCanvas(canvas, 0, 0);
  await out.toFile('preview.png');
  console.log(`preview.png (${w}x${height})`);
})();
