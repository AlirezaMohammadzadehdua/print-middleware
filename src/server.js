'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig } = require('./config');
const { createTransport } = require('./transports');
const { listWindowsPrinters } = require('./transports/spooler');
const { createQueue } = require('./queue');
const { createDedupe } = require('./dedupe');
const { renderInvoice, renderTest, ValidationError } = require('./invoice');
const { page: statusPage } = require('./statusPage');

const MAX_BODY = 1024 * 1024; // 1 MB

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

const safeEqual = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function createServer({ config = loadConfig(), queue, transport: given, dedupe } = {}) {
  const transport = given || (queue ? null : createTransport(config.printer));
  const q = queue || createQueue(transport);

  // هر رسید می‌تواند پرینتر خودش را داشته باشد (چند پرینتر شبکه / USB)
  const queues = new Map();
  const queueFor = (target) => {
    if (!target) return q;
    const key = `${target.transport}:${target.host || ''}:${target.port || ''}:${target.printerName || ''}`;
    if (!queues.has(key)) queues.set(key, createQueue(createTransport(target)));
    return queues.get(key);
  };

  const printerTarget = (body) => {
    const p = body && body.printer;
    if (p === undefined || p === null) return null;
    if (typeof p !== 'object') throw new ValidationError('printer must be an object');
    if (p.transport === 'tcp') {
      const host = String(p.host || '').trim();
      if (!host) throw new ValidationError('printer.host is required for tcp');
      return { transport: 'tcp', host, port: Number(p.port) || 9100, timeoutMs: config.printer.timeoutMs };
    }
    if (p.transport === 'spooler') {
      const printerName = String(p.printerName || config.printer.printerName || '').trim();
      if (!printerName) throw new ValidationError('printer.printerName is required for spooler');
      return { transport: 'spooler', printerName, timeoutMs: config.printer.timeoutMs };
    }
    throw new ValidationError('printer.transport must be tcp or spooler');
  };
  const printed = dedupe || createDedupe({ ttlMs: config.duplicateWindowMs });
  const renderOpts = { mode: config.renderMode, cols: config.paperCols, widthDots: config.paperDots, threshold: config.threshold, currency: config.currency };
  const log = (...a) => console.log(new Date().toISOString(), ...a);

  // برای صفحهٔ وضعیت
  const stats = { printed: 0, lastPrintAt: null };

  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    // صفحهٔ وضعیت خود برنامه هم مجاز است (http://127.0.0.1:17777)
    const selfOrigin = `http://${config.host}:${config.port}`;
    const originAllowed = !origin || origin === selfOrigin || config.allowedOrigins.includes(origin);

    const send = (status, body) => {
      const headers = { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Origin' };
      if (origin && originAllowed) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers['Access-Control-Allow-Private-Network'] = 'true';
      }
      res.writeHead(status, headers);
      res.end(body === undefined ? '' : JSON.stringify(body));
    };

    try {
      // CORS preflight (also covers Chrome's Private Network Access preflight)
      if (req.method === 'OPTIONS') {
        if (!originAllowed) return send(403, { error: 'ORIGIN_NOT_ALLOWED' });
        res.writeHead(204, {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-API-Key',
          'Access-Control-Allow-Private-Network': 'true',
          'Access-Control-Max-Age': '600',
          Vary: 'Origin',
        });
        return res.end();
      }

      if (!originAllowed) return send(403, { error: 'ORIGIN_NOT_ALLOWED' });

      const url = new URL(req.url, 'http://localhost');

      if (req.method === 'GET' && url.pathname === '/health') {
        return send(200, { ok: true, printer: transport ? transport.name : 'custom', pending: q.pending });
      }

      // آیکن برنامه: پنجرهٔ مرورگر و صفحهٔ وضعیت آن را نشان می‌دهند
      if (req.method === 'GET' && (url.pathname === '/icon.png' || url.pathname === '/favicon.ico')) {
        const file = path.join(__dirname, '..', 'assets', url.pathname === '/icon.png' ? 'icon.png' : 'icon.ico');
        try {
          const buf = fs.readFileSync(file);
          res.writeHead(200, {
            'Content-Type': url.pathname === '/icon.png' ? 'image/png' : 'image/x-icon',
            'Cache-Control': 'no-store',
          });
          return res.end(buf);
        } catch {
          return send(404, { error: 'NOT_FOUND' });
        }
      }

      // صفحه و وضعیت را بدون کلید می‌دهیم: این صفحه فقط روی همین کامپیوتر باز می‌شود
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(statusPage({ apiKey: config.apiKey, port: config.port }));
      }

      if (req.method === 'GET' && url.pathname === '/status') {
        return send(200, {
          ok: true,
          printer: transport ? transport.name : 'custom',
          printed: stats.printed,
          lastPrintAt: stats.lastPrintAt,
        });
      }

      if (req.method === 'POST' && url.pathname === '/quit') {
        // فقط صفحهٔ خودمان مجاز است؛ صفحهٔ سایت‌های دیگر Origin دارد
        if (origin && origin !== selfOrigin && !config.allowedOrigins.includes(origin) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) {
          return send(403, { error: 'ORIGIN_NOT_ALLOWED' });
        }
        send(200, { ok: true });
        log('quit requested from status page');
        setTimeout(() => process.exit(0), 150);
        return undefined;
      }

      if (config.apiKey && !safeEqual(String(req.headers['x-api-key'] || ''), config.apiKey)) {
        return send(401, { error: 'UNAUTHORIZED' });
      }

      // فهرست پرینترهای ویندوز؛ برای انتخاب نام پرینتر USB در تنظیمات سایت
      if (req.method === 'GET' && url.pathname === '/printers') {
        try {
          const printers = transport && transport.list
            ? await transport.list()
            : await listWindowsPrinters({ timeoutMs: config.printer.timeoutMs });
          return send(200, { printers });
        } catch (err) {
          return send(501, { error: 'NOT_SUPPORTED', message: 'Printer list is only available on Windows' });
        }
      }

      if (req.method === 'POST' && url.pathname === '/print/invoice') {
        const body = await readJson(req);
        // همان رسید ممکن است دوباره برسد (مرورگر و پشتیبان سرور). فقط یک بار چاپ شود.
        if (!printed.claim(body && body.printId)) {
          log('duplicate invoice ignored', String(body.printId));
          return send(200, { ok: true, duplicate: true, bytes: 0, warnings: [] });
        }
        const target = printerTarget(body);
        const { data, warnings } = await renderInvoice(body, renderOpts);
        await queueFor(target).print(data);
        stats.printed++;
        stats.lastPrintAt = Date.now();
        log('printed invoice', data.length, 'bytes');
        return send(200, { ok: true, bytes: data.length, warnings });
      }

      if (req.method === 'POST' && url.pathname === '/print/test') {
        const body = await readJson(req);
        const target = printerTarget(body);
        const { data } = await renderTest(renderOpts);
        await queueFor(target).print(data);
        stats.printed++;
        stats.lastPrintAt = Date.now();
        return send(200, { ok: true, bytes: data.length });
      }

      if (req.method === 'POST' && url.pathname === '/print/raw') {
        const body = await readJson(req);
        if (typeof body.dataBase64 !== 'string') throw new ValidationError('dataBase64 (string) is required');
        const data = Buffer.from(body.dataBase64, 'base64');
        if (!data.length) throw new ValidationError('dataBase64 decoded to zero bytes');
        await q.print(data);
        return send(200, { ok: true, bytes: data.length });
      }

      return send(404, { error: 'NOT_FOUND' });
    } catch (err) {
      if (err instanceof ValidationError) return send(422, { error: 'VALIDATION', message: err.message });
      if (err.status) return send(err.status, { error: 'BAD_REQUEST', message: err.message });
      if (['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ECONNRESET', 'ESPOOLER'].includes(err.code)) {
        log('printer error', err.code);
        return send(502, { error: 'PRINTER_UNREACHABLE', code: err.code });
      }
      log('unexpected error', err);
      return send(500, { error: 'INTERNAL' });
    }
  });
}

function start() {
  const config = loadConfig();
  if (!config.apiKey) console.warn('WARNING: API_KEY is empty - any local process/allowed origin can print.');
  const transport = createTransport(config.printer);
  const server = createServer({ config, queue: createQueue(transport), transport });
  server.listen(config.port, config.host, () =>
    console.log(`print-middleware on http://${config.host}:${config.port} -> ${transport.name} (render: ${config.renderMode})`));
  return server;
}

if (require.main === module) {
  start();
}

module.exports = { createServer, start };
