'use strict';
// Entry point for the packaged Windows app (CafePrint.exe).
// Reads .env beside the exe (if present), starts the print server, writes a log file
// and shows a message box if something goes wrong.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn, spawnSync } = require('node:child_process');

const appDir = process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..');
const dataDir = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'CafePrint');
const logFile = path.join(dataDir, 'cafeprint.log');
const uiProfileDir = path.join(dataDir, 'ui-profile');

// اندازهٔ ثابت پنجرهٔ وضعیت (بدون امکان تغییر اندازه) - تقریباً مربع
const WINDOW = { width: 560, height: 540 };

// اجرای خودکار با ویندوز: فقط آیکن tray، بدون پنجره
const trayOnly = process.argv.includes('--tray') || process.env.CAFEPRINT_START_TRAY === '1';

fs.mkdirSync(dataDir, { recursive: true });

function log(...parts) {
  const line = `${new Date().toISOString()} ${parts.join(' ')}`;
  try { fs.appendFileSync(logFile, line + '\n'); } catch { /* ignore */ }
  console.log(line);
}

// ویندوز با spawn و execFile یک‌جور رفتار نمی‌کند: مرورگر با spawn باز می‌شود
// و PowerShell با execFile درست اجرا می‌شود. هر دو باید از این پروسه جدا بمانند.
function openWindowApp(file, args) {
  spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
}

function runPowerShell(script) {
  execFile('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', script],
    { windowsHide: true, detached: true, stdio: 'ignore' }, () => {}).unref();
}

function messageBox(text) {
  runPowerShell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show(${JSON.stringify(text)}, 'CafePrint')`);
}

// میان‌بر در پوشهٔ Startup می‌سازد تا برنامه با روشن شدن ویندوز و فقط در tray اجرا شود
function installAutostart() {
  if (process.platform !== 'win32') return false;
  const quote = (v) => `'${v.replace(/'/g, "''")}'`;
  const link = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows',
    'Start Menu', 'Programs', 'Startup', 'CafePrint.lnk');
  const script = '$s = (New-Object -ComObject WScript.Shell).CreateShortcut(' + quote(link) + '); '
    + '$s.TargetPath = ' + quote(process.execPath) + '; $s.Arguments = \'--tray\'; '
    + '$s.WorkingDirectory = ' + quote(path.dirname(process.execPath)) + '; '
    + '$s.IconLocation = ' + quote(process.execPath) + " + ',0'; $s.Save()";
  const run = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true });
  return run.status === 0 && fs.existsSync(link);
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

// پنجرهٔ app مرورگر با پارامترهای سوییچ باز می‌شود و ویندوز اجازهٔ تغییر اندازه می‌دهد.
// با Win32 نوار لبهٔ تغییر اندازه و دکمهٔ بزرگ‌نمایی را برمی‌داریم و اندازه را ثابت می‌کنیم.
function lockWindowSize(marker) {
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class CafePrintWin {
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
}
"@
$hwnd = [IntPtr]::Zero
for ($i = 0; $i -lt 60; $i++) {
  $proc = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' or Name='chrome.exe'" |
    Where-Object { $_.CommandLine -like '*${marker}*' } |
    Select-Object -First 1
  if ($proc) {
    $h = (Get-Process -Id $proc.ProcessId).MainWindowHandle
    if ($h -ne 0) { $hwnd = [IntPtr]$h; break }
  }
  Start-Sleep -Milliseconds 250
}
if ($hwnd -ne [IntPtr]::Zero) {
  # WS_THICKFRAME (0x00040000) و WS_MAXIMIZEBOX (0x00010000) را بردار
  $style = [CafePrintWin]::GetWindowLong($hwnd, -16)
  $style = $style -band (-bnot 0x00040000) -band (-bnot 0x00010000)
  [CafePrintWin]::SetWindowLong($hwnd, -16, $style) | Out-Null
  $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $x = [int](($area.Width - ${WINDOW.width}) / 2) + $area.X
  $y = [int](($area.Height - ${WINDOW.height}) / 2) + $area.Y
  # SWP_FRAMECHANGED (0x20) + SWP_NOZORDER (0x4)
  [CafePrintWin]::SetWindowPos($hwnd, [IntPtr]::Zero, $x, $y, ${WINDOW.width}, ${WINDOW.height}, 0x24) | Out-Null
}
`;
  runPowerShell(script);
}

// صفحهٔ وضعیت را در پنجرهٔ خودش باز می‌کند تا مشتری ببیند برنامه روشن است
function openStatusPage(url) {
  if (process.env.CAFEPRINT_NO_BROWSER === '1') return;

  if (process.platform === 'win32') {
    const browser = appBrowserPath();
    if (browser) {
      // نشانهٔ یکتا در آدرس، تا پنجرهٔ همین اجرا را در فهرست پروسه‌ها پیدا کنیم
      const marker = `cpwin${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      log('opening status window with', browser);
      // پنجره باید بعد از بسته شدن همین پروسه هم باز بماند
      openWindowApp(browser, [
        `--app=${url}?${marker}`,
        `--window-size=${WINDOW.width},${WINDOW.height}`,
        `--user-data-dir=${uiProfileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
      ]);
      lockWindowSize(marker);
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
  runPowerShell(script);
}

// آیکن tray ویندوز: برنامه در پس‌زمینه می‌ماند، پنجره از tray باز می‌شود و
// «خروج کامل» سرویس را می‌بندد. یک نمونه بیش‌تر اجرا نمی‌شود (mutex).
function startTray(port) {
  if (process.platform !== 'win32' || process.env.CAFEPRINT_NO_TRAY === '1') return false;

  const exePath = process.execPath;
  const exeArgs = process.pkg ? [] : [path.join(appDir, 'scripts', 'start.js')];
  const argList = exeArgs.map((a) => `'${a.replace(/'/g, "''")}'`).join(',');
  const startLine = argList
    ? `Start-Process -FilePath '${exePath.replace(/'/g, "''")}' -ArgumentList @(${argList}) -WindowStyle Hidden`
    : `Start-Process -FilePath '${exePath.replace(/'/g, "''")}'`;
  const statusUrl = `http://127.0.0.1:${port}/status`;
  const quitUrl = `http://127.0.0.1:${port}/quit`;

  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\\CafePrintTray', [ref]$created)
if (-not $created) { exit }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$ni = New-Object System.Windows.Forms.NotifyIcon
$icon = [System.Drawing.Icon]::ExtractAssociatedIcon('${exePath.replace(/'/g, "''")}')
if (-not $icon) { $icon = [System.Drawing.SystemIcons]::Application }
$ni.Icon = $icon
$ni.Text = 'CafePrint - روشن است'

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$openItem = New-Object System.Windows.Forms.ToolStripMenuItem -ArgumentList 'نمایش پنجره'
$openItem.add_Click({ ${startLine} })
$quitItem = New-Object System.Windows.Forms.ToolStripMenuItem -ArgumentList 'خروج کامل'
$quitItem.add_Click({
  try { Invoke-WebRequest -UseBasicParsing -Method POST -Uri '${quitUrl}' -TimeoutSec 3 | Out-Null } catch { }
  $ni.Visible = $false
  [System.Windows.Forms.Application]::Exit()
})
$menu.Items.Add($openItem) | Out-Null
$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null
$menu.Items.Add($quitItem) | Out-Null
$ni.ContextMenuStrip = $menu
$ni.add_MouseDoubleClick({ ${startLine} })

# اگر سرویس بسته شد، آیکن هم برود
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 4000
$timer.add_Tick({
  try { Invoke-WebRequest -UseBasicParsing -Uri '${statusUrl}' -TimeoutSec 2 | Out-Null } catch {
    $ni.Visible = $false
    [System.Windows.Forms.Application]::Exit()
  }
})
$timer.Start()

$ni.Visible = $true
$ni.ShowBalloonTip(4000, 'CafePrint', 'برنامه روشن است. پنجره را می‌توانی ببندی؛ از آیکن tray بازش کن.', 'Info')
[System.Windows.Forms.Application]::Run()
`;
  runPowerShell(script);
  log('tray icon started');
  return true;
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

if (process.argv.includes('--install-autostart')) {
  const ok = installAutostart();
  log('install autostart', ok ? 'ok' : 'failed');
  if (ok) {
    notify('CafePrint', 'اجرای خودکار ثبت شد. با روشن شدن ویندوز فقط آیکن tray می‌آید.');
  } else {
    messageBox('ثبت اجرای خودکار CafePrint نشد.');
  }
  process.exit(ok ? 0 : 1);
}

const { start } = require('./server.js');
const config = require('./config').loadConfig();

const server = start();
const statusUrl = `http://${config.host}:${config.port}/`;
server.on('listening', () => {
  log('listening on', `http://${config.host}:${server.address().port}`, '-> printer', config.printer.transport);
  const tray = startTray(server.address().port);
  if (!tray) notify('CafePrint', 'روشن شد. پنجرهٔ وضعیت را باز می‌کنم.');
  if (!trayOnly) openStatusPage(statusUrl);
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    log('port', config.port, 'is already in use - CafePrint looks already running');
    if (!trayOnly) openStatusPage(statusUrl); // برنامهٔ قبلی باز است: صفحهٔ وضعیتش را نشان بده
    // کمی صبر کن تا پنجرهٔ مرورگر جدا شود و باز بماند
    setTimeout(() => process.exit(0), 2000);
    return;
  }
  log('server error', err.message);
  messageBox(`خطا در اجرای CafePrint:\n${err.message}\n\nفایل لاگ: ${logFile}`);
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  log('uncaught', err && err.stack ? err.stack : String(err));
  messageBox(`خطای غیرمنتظره در CafePrint:\n${err.message}\n\nفایل لاگ: ${logFile}`);
});
