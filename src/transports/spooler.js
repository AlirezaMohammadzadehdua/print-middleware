'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'raw-print.ps1');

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

/** Windows: sends raw bytes to an installed printer by its name (as shown in "Printers & scanners"). */
function createSpoolerTransport({ printerName, timeoutMs }) {
  if (!printerName) throw new Error('PRINTER_NAME is required when PRINTER_TRANSPORT=spooler');
  return {
    name: `spooler://${printerName}`,
    async send(buf) {
      const file = path.join(os.tmpdir(), `print-${process.pid}-${Date.now()}.bin`);
      await fs.writeFile(file, buf);
      try { await run(['-File', SCRIPT, '-PrinterName', printerName, '-DataPath', file], { timeoutMs }); }
      finally { fs.unlink(file).catch(() => {}); }
    },
    async list() {
      const out = await run(['-Command', 'Get-Printer | Select-Object Name,DriverName,PortName | ConvertTo-Json -Compress'], { timeoutMs });
      const parsed = out.trim() ? JSON.parse(out) : [];
      return Array.isArray(parsed) ? parsed : [parsed];
    },
  };
}
module.exports = { createSpoolerTransport };
