'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { RAW_PRINT_PS1 } = require('./raw-print-script');

// اسکریپت داخل exe هم هست؛ یک بار روی دیسک نوشته می‌شود و بعد اجرا می‌شود.
let scriptPath = null;
function scriptFile() {
  if (scriptPath) return scriptPath;
  const dir = path.join(os.tmpdir(), 'CafePrint');
  fsSync.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'raw-print.ps1');
  fsSync.writeFileSync(file, RAW_PRINT_PS1, 'utf8');
  scriptPath = file;
  return file;
}

function run(args, { timeoutMs }) {
  return new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { ps.kill(); reject(Object.assign(new Error('Spooler timeout'), { code: 'ETIMEDOUT' })); }, timeoutMs);
    ps.stdout.on('data', (d) => (out += d));
    ps.stderr.on('data', (d) => (err += d));
    ps.on('error', (e) => { clearTimeout(timer); reject(Object.assign(e, { code: 'ESPOOLER' })); });
    ps.on('close', (code) => {
      clearTimeout(timer);
      code === 0 ? resolve(out) : reject(Object.assign(new Error(err.trim() || `powershell exit ${code}`), { code: 'ESPOOLER' }));
    });
  });
}

/** نام پرینترهای نصب‌شده در ویندوز (برای انتخاب در سایت) */
async function listWindowsPrinters({ timeoutMs = 5000 } = {}) {
  const out = await run(['-Command', 'Get-Printer | Select-Object Name,DriverName,PortName | ConvertTo-Json -Compress'], { timeoutMs });
  const parsed = out.trim() ? JSON.parse(out) : [];
  return Array.isArray(parsed) ? parsed : [parsed];
}

/** Windows: sends raw bytes to an installed printer by its name (as shown in "Printers & scanners"). */
function createSpoolerTransport({ printerName, timeoutMs }) {
  if (!printerName) throw new Error('PRINTER_NAME is required when PRINTER_TRANSPORT=spooler');
  return {
    name: `spooler://${printerName}`,
    async send(buf) {
      const file = path.join(os.tmpdir(), `print-${process.pid}-${Date.now()}.bin`);
      await fs.writeFile(file, buf);
      try { await run(['-File', scriptFile(), '-PrinterName', printerName, '-DataPath', file], { timeoutMs }); }
      finally { fs.unlink(file).catch(() => {}); }
    },
    async list() {
      return listWindowsPrinters({ timeoutMs });
    },
  };
}
module.exports = { createSpoolerTransport, listWindowsPrinters };
