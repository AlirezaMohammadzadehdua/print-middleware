'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const { createServer } = require('../src/server');
const { loadConfig } = require('../src/config');

// Fake printer: captures every byte it receives.
function startFakePrinter() {
  return new Promise((resolve) => {
    const received = [];
    const srv = net.createServer((s) => { const c = []; s.on('data', (d) => c.push(d)); s.on('end', () => received.push(Buffer.concat(c))); });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, received, port: srv.address().port }));
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function setup(extraEnv = {}) {
  const printer = await startFakePrinter();
  const config = loadConfig({
    PRINTER_PORT: String(printer.port), API_KEY: 'k', ALLOWED_ORIGINS: 'http://app.test',
    PRINTER_TIMEOUT_MS: '1000', RENDER_MODE: 'text', ...extraEnv,
  });
  const server = createServer({ config });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { printer, server, base, close: () => { server.close(); printer.srv.close(); } };
}
const post = (base, path, body, headers = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': 'k', ...headers }, body: JSON.stringify(body) });

test('invoice -> ESC/POS bytes reach the printer', async () => {
  const t = await setup();
  const res = await post(t.base, '/print/invoice', {
    shopName: 'Shop', number: '1', barcode: '1', items: [{ name: 'A', qty: 2, price: 10 }],
  });
  assert.strictEqual(res.status, 200);
  await wait(100);
  const bytes = t.printer.received[0];
  assert.deepStrictEqual([...bytes.subarray(0, 2)], [0x1b, 0x40], 'starts with ESC @');
  assert.deepStrictEqual([...bytes.subarray(-4)], [0x1d, 0x56, 0x42, 0x00], 'ends with cut');
  assert.ok(bytes.includes(Buffer.from('TOTAL')));
  assert.ok(bytes.includes(Buffer.from('20.00')));
  t.close();
});

test('rejects missing/invalid API key', async () => {
  const t = await setup();
  const res = await post(t.base, '/print/test', {}, { 'X-API-Key': 'wrong' });
  assert.strictEqual(res.status, 401);
  t.close();
});

test('validation errors return 422', async () => {
  const t = await setup();
  const res = await post(t.base, '/print/invoice', { items: [] });
  assert.strictEqual(res.status, 422);
  t.close();
});

test('CORS: allowed origin preflight ok, other origin blocked', async () => {
  const t = await setup();
  const ok = await fetch(t.base + '/print/invoice', { method: 'OPTIONS', headers: { Origin: 'http://app.test', 'Access-Control-Request-Method': 'POST' } });
  assert.strictEqual(ok.status, 204);
  assert.strictEqual(ok.headers.get('access-control-allow-private-network'), 'true');
  const bad = await fetch(t.base + '/print/invoice', { method: 'OPTIONS', headers: { Origin: 'http://evil.test' } });
  assert.strictEqual(bad.status, 403);
  t.close();
});

test('printer down -> 502 PRINTER_UNREACHABLE', async () => {
  const t = await setup({ PRINTER_PORT: '1' });
  const res = await post(t.base, '/print/test', {});
  assert.strictEqual(res.status, 502);
  assert.strictEqual((await res.json()).error, 'PRINTER_UNREACHABLE');
  t.close();
});

test('non-ASCII text yields a warning, not a crash', async () => {
  const t = await setup();
  const res = await post(t.base, '/print/invoice', { items: [{ name: 'کالا', qty: 1, price: 1 }] });
  const body = await res.json();
  assert.strictEqual(res.status, 200);
  assert.ok(body.warnings.length === 1);
  t.close();
});

test('same printId is printed only once', async () => {
  const t = await setup();
  const body = { shopName: 'Shop', number: '1', printId: 'A-1-customer', items: [{ name: 'A', qty: 1, price: 10 }] };
  const first = await post(t.base, '/print/invoice', body);
  const second = await post(t.base, '/print/invoice', body);
  assert.strictEqual(first.status, 200);
  assert.strictEqual(second.status, 200);
  assert.strictEqual((await second.json()).duplicate, true);
  await wait(150);
  assert.strictEqual(t.printer.received.length, 1, 'only one receipt reached the printer');
  t.close();
});

test('different printIds print separately, invoices without printId always print', async () => {
  const t = await setup();
  const base = { shopName: 'Shop', items: [{ name: 'A', qty: 1, price: 10 }] };
  await post(t.base, '/print/invoice', { ...base, number: '1', printId: 'A-1-customer' });
  await post(t.base, '/print/invoice', { ...base, number: '1', printId: 'A-1-barista' });
  await post(t.base, '/print/invoice', { ...base, number: '2' });
  await post(t.base, '/print/invoice', { ...base, number: '2' });
  await wait(200);
  assert.strictEqual(t.printer.received.length, 4);
  t.close();
});

test('invoice can choose its own printer and skip the cut', async () => {
  const t = await setup();
  const other = await startFakePrinter();
  const res = await post(t.base, '/print/invoice', {
    number: '9', items: [{ name: 'A', qty: 1, price: 1 }],
    printer: { transport: 'tcp', host: '127.0.0.1', port: other.port }, cut: false,
  });
  assert.strictEqual(res.status, 200);
  await wait(150);
  assert.strictEqual(t.printer.received.length, 0, 'default printer is not used');
  assert.strictEqual(other.received.length, 1, 'receipt went to the given printer');
  assert.ok(!other.received[0].includes(Buffer.from([0x1d, 0x56, 0x42, 0x00])), 'no cut command');
  other.srv.close();
  t.close();
});

test('invalid printer target returns 422', async () => {
  const t = await setup();
  const res = await post(t.base, '/print/invoice', {
    items: [{ name: 'A', qty: 1, price: 1 }], printer: { transport: 'tcp' },
  });
  assert.strictEqual(res.status, 422);
  t.close();
});

test('concurrent jobs are not interleaved', async () => {
  const t = await setup();
  await Promise.all([1, 2, 3].map((n) => post(t.base, '/print/invoice', { number: String(n), items: [{ name: 'X', qty: 1, price: 1 }] })));
  await wait(200);
  assert.strictEqual(t.printer.received.length, 3);
  t.printer.received.forEach((b) => assert.deepStrictEqual([...b.subarray(0, 2)], [0x1b, 0x40]));
  t.close();
});

test('image mode: Persian invoice -> raster (GS v 0) with no warnings', async () => {
  const t = await setup({ RENDER_MODE: 'image' });
  const res = await post(t.base, '/print/invoice', {
    shopName: 'کارگاه چاپ نگین', number: '10025', date: '2026-12-09T16:40', barcode: '10025',
    items: [{ name: 'تیشرت طرح نگین‌کاری شده', qty: 2, price: 120000 }], discount: 5000,
  });
  const body = await res.json();
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(body.warnings, []);
  await wait(200);
  const bytes = t.printer.received[0];
  assert.deepStrictEqual([...bytes.subarray(0, 2)], [0x1b, 0x40]);
  assert.ok(bytes.includes(Buffer.from([0x1d, 0x76, 0x30, 0x00, 72, 0])), 'raster header: 72 bytes/row = 576 dots');
  assert.ok(bytes.includes(Buffer.from([0x1d, 0x6b, 73])), 'native barcode present');
  assert.deepStrictEqual([...bytes.subarray(-4)], [0x1d, 0x56, 0x42, 0x00]);
  assert.ok(bytes.some((b, i) => i > 20 && b !== 0), 'image has black pixels');
  t.close();
});

test('raster: bands split at 256 rows and bit order is MSB-first', () => {
  const { toRasterCommands } = require('../src/render/raster');
  const w = 16, h = 300, rgba = Buffer.alloc(w * h * 4, 255);
  rgba[0] = rgba[1] = rgba[2] = 0; // pixel (0,0) black
  const out = toRasterCommands(rgba, w, h);
  assert.deepStrictEqual([...out.subarray(0, 8)], [0x1d, 0x76, 0x30, 0, 2, 0, 0, 1]); // 256 rows -> yL=0,yH=1
  assert.strictEqual(out[8], 0x80);
  assert.strictEqual(out.length, 8 + 2 * 256 + 8 + 2 * 44);
});

test('Jalali date formatting', () => {
  const { formatDate } = require('../src/render/invoiceImage');
  assert.ok(formatDate('2026-12-09').startsWith('۱۴۰۵/۰۹/۱۸'));
});
