'use strict';
// صفحهٔ وضعیت که با اجرای CafePrint.exe در مرورگر باز می‌شود.
// مشتری از اینجا می‌فهمد برنامه روشن است یا نه، و می‌تواند چاپ آزمایشی بگیرد.

function page({ apiKey = '', port = 17777 } = {}) {
  const key = JSON.stringify(apiKey);
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CafePrint</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='22' fill='%232563eb'/%3E%3Crect x='28' y='26' width='44' height='18' rx='4' fill='white'/%3E%3Crect x='22' y='44' width='56' height='24' rx='6' fill='white'/%3E%3Crect x='32' y='58' width='36' height='20' rx='3' fill='%232563eb'/%3E%3C/svg%3E">
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
         font-family: Tahoma, "Segoe UI", sans-serif; background: #0f172a; color: #e2e8f0; }
  .card { width: min(520px, 92vw); background: #16213f; border-radius: 18px; padding: 28px 26px;
          box-shadow: 0 20px 50px rgba(0,0,0,.4); }
  .head { display: flex; align-items: center; gap: 14px; margin-bottom: 22px; }
  .dot { width: 18px; height: 18px; border-radius: 50%; background: #64748b; flex: none;
         box-shadow: 0 0 0 6px rgba(100,116,139,.18); transition: background .2s; }
  .dot.ok { background: #22c55e; box-shadow: 0 0 0 6px rgba(34,197,94,.18); }
  .dot.bad { background: #ef4444; box-shadow: 0 0 0 6px rgba(239,68,68,.18); }
  h1 { font-size: 20px; margin: 0; }
  .sub { font-size: 13px; color: #94a3b8; margin-top: 4px; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 10px 14px; font-size: 14px;
       margin: 0 0 22px; padding: 16px; background: rgba(255,255,255,.04); border-radius: 12px; }
  dt { color: #94a3b8; }
  dd { margin: 0; direction: ltr; text-align: right; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; }
  button { flex: 1 1 140px; padding: 13px 14px; border: 0; border-radius: 12px; font-size: 15px;
           font-family: inherit; cursor: pointer; }
  #test { background: #2563eb; color: #fff; }
  #bg { background: #0e7490; color: #fff; }
  #quit { background: #334155; color: #e2e8f0; }
  button:disabled { opacity: .55; cursor: default; }
  .msg { margin-top: 14px; font-size: 13px; min-height: 20px; color: #93c5fd; }
  .msg.err { color: #fca5a5; }
</style>
</head>
<body>
<div class="card">
  <div class="head">
    <span class="dot" id="dot"></span>
    <div>
      <h1 id="title">CafePrint</h1>
      <div class="sub" id="sub">در حال بررسی…</div>
    </div>
  </div>

  <dl>
    <dt>پرینتر</dt><dd id="printer">—</dd>
    <dt>پورت</dt><dd>${port}</dd>
    <dt>رسیدهای چاپ‌شده</dt><dd id="count">0</dd>
    <dt>آخرین چاپ</dt><dd id="last">—</dd>
  </dl>

  <div class="row">
    <button id="test">چاپ آزمایشی</button>
    <button id="bg">اجرا در پس‌زمینه</button>
    <button id="quit">خروج کامل</button>
  </div>
  <div class="msg" id="msg"></div>
</div>

<script>
  const API_KEY = ${key};
  const msg = document.getElementById('msg');
  const dot = document.getElementById('dot');
  const title = document.getElementById('title');
  const sub = document.getElementById('sub');

  function say(text, isError) {
    msg.textContent = text || '';
    msg.className = 'msg' + (isError ? ' err' : '');
  }

  function faTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }) +
           ' — ' + d.toLocaleDateString('fa-IR');
  }

  async function refresh() {
    try {
      const res = await fetch('/status', { cache: 'no-store' });
      const s = await res.json();
      dot.className = 'dot ok';
      title.textContent = 'CafePrint روشن است';
      sub.textContent = 'بستن پنجره برنامه را نمی‌بندد؛ از آیکن tray بازش کن.';
      document.getElementById('count').textContent = s.printed;
      document.getElementById('last').textContent = faTime(s.lastPrintAt);
      document.getElementById('printer').textContent = s.printer;
    } catch (e) {
      dot.className = 'dot bad';
      title.textContent = 'CafePrint قطع شد';
      sub.textContent = 'برنامه بسته شده یا پاسخ نمی‌دهد.';
    }
  }

  document.getElementById('test').addEventListener('click', async function () {
    const btn = this;
    btn.disabled = true;
    say('در حال ارسال…');
    try {
      const res = await fetch('/print/test', { method: 'POST', headers: { 'X-API-Key': API_KEY } });
      const body = await res.json();
      if (res.ok) say('رسید آزمایشی به پرینتر رفت.');
      else if (body.error === 'PRINTER_UNREACHABLE') say('پرینتر پاسخ نداد. کابل و برق پرینتر را بررسی کن.', true);
      else say('چاپ نشد: ' + (body.error || res.status), true);
    } catch (e) {
      say('به برنامه وصل نشد.', true);
    }
    btn.disabled = false;
    refresh();
  });

  // پنجره بسته می‌شود ولی سرویس و آیکن tray روشن می‌مانند
  document.getElementById('bg').addEventListener('click', function () {
    window.close();
    say('این پنجره را با ✕ ببند. برنامه در tray روشن می‌ماند.');
  });

  document.getElementById('quit').addEventListener('click', async function () {
    if (!confirm('CafePrint کامل بسته شود؟ بعد از آن چاپ از مرورگر انجام نمی‌شود.')) return;
    this.disabled = true;
    try { await fetch('/quit', { method: 'POST' }); } catch (e) { /* برنامه بسته شد */ }
    document.body.innerHTML = '<div class="card"><h1>CafePrint بسته شد</h1>'
      + '<div class="sub">برای چاپ دوباره، فایل CafePrint.exe را اجرا کن یا آن را در startup ویندوز بگذار.</div></div>';
  });

  refresh();
  setInterval(refresh, 3000);
</script>
</body>
</html>`;
}

module.exports = { page };
