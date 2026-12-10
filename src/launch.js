'use strict';
// Entry point for the packaged Windows app (CafePrint.exe).
// Reads .env beside the exe (if present), starts the print server, writes a log file
// and shows a message box if something goes wrong.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const appDir = process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..');
const dataDir = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'CafePrint');
const logFile = path.join(dataDir, 'cafeprint.log');

fs.mkdirSync(dataDir, { recursive: true });

function log(...parts) {
  const line = `${new Date().toISOString()} ${parts.join(' ')}`;
  try { fs.appendFileSync(logFile, line + '\n'); } catch { /* ignore */ }
  console.log(line);
}

function messageBox(text) {
  const script = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show(${JSON.stringify(text)}, 'CafePrint')`;
  execFile('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', script], () => {});
}

// مرورگر را در حالت برنامه (app) اجرا می‌کنیم: پنجرهٔ جدا، بدون تب و نوار آدرس
function appBrowserPath() {
  const roots = [
    process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA,
  ].filter(Boolean);
  const relative = [
    'Microsoft/Edge/Application/msedge.exe',
    'Google/Chrome/Application/chrome.exe',
  ];
  for (const rel of relative) {
    for (const root of roots) {
      const file = path.join(root, rel);
      if (fs.existsSync(file)) return file;
    }
  }
  return null;
}

// صفحهٔ وضعیت را در پنجرهٔ خودش باز می‌کند تا مشتری ببیند برنامه روشن است
function openStatusPage(url) {
  if (process.env.CAFEPRINT_NO_BROWSER === '1') return;

  if (process.platform === 'win32') {
    const browser = appBrowserPath();
    if (browser) {
      log('opening status window with', browser);
      execFile(browser, [`--app=${url}`, '--window-size=560,780'], { windowsHide: false }, () => {});
      return;
    }
    // اگر Edge یا Chrome نبود، در مرورگر پیش‌فرض باز شود
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true }, () => {});
  } else {
    execFile('xdg-open', [url], { windowsHide: true }, () => {});
  }
}

function notify(title, text) {
  if (process.platform !== 'win32') return;
  const script = 'Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; '
    + '$n = New-Object System.Windows.Forms.NotifyIcon; '
    + '$n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true; '
    + `$n.ShowBalloonTip(4000, ${JSON.stringify(title)}, ${JSON.stringify(text)}, 'Info'); `
    + 'Start-Sleep -Seconds 5; $n.Visible = $false; $n.Dispose()';
  const child = execFile('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', script],
    { windowsHide: true, detached: true, stdio: 'ignore' }, () => {});
  if (child && child.unref) child.unref();
}

// .env beside the exe wins over the shell environment (some shells export PORT=0)
for (const file of [path.join(appDir, '.env'), path.join(dataDir, '.env')]) {
  if (!fs.existsSync(file)) continue;
  log('reading config', file);
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[m[1]] = value;
  }
}

process.env.CAFEPRINT_LOG = logFile;
process.env.CAFEPRINT_FONT_CACHE = path.join(dataDir, 'fonts');

log('starting, dir =', appDir, 'node =', process.version);

const { start } = require('./server.js');
const config = require('./config').loadConfig();

const server = start();
const statusUrl = `http://${config.host}:${config.port}/`;
server.on('listening', () => {
  log('listening on', `http://${config.host}:${server.address().port}`, '-> printer', config.printer.transport);
  notify('CafePrint', 'روشن شد. پنجرهٔ وضعیت را باز می‌کنم.');
  openStatusPage(statusUrl);
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    log('port', config.port, 'is already in use - CafePrint looks already running');
    openStatusPage(statusUrl); // برنامهٔ قبلی باز است: صفحهٔ وضعیتش را نشان بده
    process.exit(0);
  }
  log('server error', err.message);
  messageBox(`خطا در اجرای CafePrint:\n${err.message}\n\nفایل لاگ: ${logFile}`);
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  log('uncaught', err && err.stack ? err.stack : String(err));
  messageBox(`خطای غیرمنتظره در CafePrint:\n${err.message}\n\nفایل لاگ: ${logFile}`);
});
