'use strict';
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

function loadConfig(env = process.env) {
  return {
    host: env.HOST || '127.0.0.1',
    port: num(env.PORT, 17777),
    apiKey: env.API_KEY || '',
    allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    printer: {
      transport: env.PRINTER_TRANSPORT || 'tcp',
      host: env.PRINTER_HOST || '127.0.0.1',
      port: num(env.PRINTER_PORT, 9100),
      printerName: env.PRINTER_NAME || '',
      timeoutMs: num(env.PRINTER_TIMEOUT_MS, 5000),
    },
    paperCols: num(env.PAPER_COLS, 42),
    renderMode: env.RENDER_MODE === 'text' ? 'text' : 'image',
    paperDots: num(env.PAPER_DOTS, 576),      // 576 = 80mm, 384 = 58mm (must be multiple of 8)
    threshold: num(env.THRESHOLD, 140),       // 0-255; lower = lighter print
    currency: env.CURRENCY || 'تومان',
    duplicateWindowMs: num(env.DUPLICATE_WINDOW_MS, 120000), // جلوگیری از چاپ تکراری یک رسید
  };
}
module.exports = { loadConfig };
