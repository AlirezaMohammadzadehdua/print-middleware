'use strict';
// Renders the newest real order of the cafe360 site to a PNG, without a printer.
// The invoice is built by the site itself (includes/PrintBridge.php), so this is
// exactly the ticket the printer would get.
//
// Usage:
//   npm run preview-order                    newest order, customer receipt
//   npm run preview-order -- --order=5       a specific order id
//   npm run preview-order -- --barista       barista receipt (no prices)
//   npm run preview-order -- --out=my.png    custom output file
//
// Site path and PHP binary can be changed with CAFE360_PATH and PHP_BIN.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { renderInvoiceBitmap } = require('../src/render/invoiceImage');
const { Canvas } = require('skia-canvas');

const args = process.argv.slice(2);
const argValue = (name) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};

const sitePath = process.env.CAFE360_PATH || 'D:/projects/cafe360';
const phpBin = process.env.PHP_BIN || 'C:/xampp/php/php.exe';
const orderId = Number(argValue('order') || 0);
const barista = args.includes('--barista');
const outFile = path.resolve(argValue('out') || 'preview-order.png');

const phpCode = `<?php
$site = getenv('SITE_PATH');
require $site . '/config/database.php';
require $site . '/includes/PrintBridge.php';

$id = (int)getenv('ORDER_ID');
$sql = $id > 0
    ? 'SELECT * FROM orders WHERE id = ' . $id . ' LIMIT 1'
    : 'SELECT * FROM orders ORDER BY id DESC LIMIT 1';
$o = $pdo->query($sql)->fetch(PDO::FETCH_ASSOC);
if (!$o) { fwrite(STDERR, "سفارشی پیدا نشد\\n"); exit(1); }

$t = $pdo->query('SELECT name FROM tenants WHERE id = ' . (int)$o['tenant_id'])->fetch(PDO::FETCH_ASSOC);
$items = json_decode($o['items'], true) ?: [];
$total = 0;
foreach ($items as $it) { $total += $it['total'] ?? ($it['price'] * $it['qty']); }
$total += (int)($o['extra_cost'] ?? 0);

$order = [
    'table_number'   => $o['table_number'],
    'order_number'   => $o['order_number'],
    'items'          => $items,
    'total'          => $total,
    'payment_method' => $o['payment_method'],
    'is_takeaway'    => $o['is_takeaway'],
    'is_delivery'    => $o['is_delivery'],
    'full_name'      => $o['full_name'],
    'phone_number'   => $o['phone_number'],
    'created_at'     => $o['created_at'],
];

echo json_encode(PrintBridge::buildInvoice($order, $t['name'], getenv('BARISTA') === '1'), JSON_UNESCAPED_UNICODE);
`;

async function main() {
  const phpFile = path.join(os.tmpdir(), `cafe360_preview_${process.pid}.php`);
  fs.writeFileSync(phpFile, phpCode);

  let stdout;
  try {
    stdout = execFileSync(phpBin, [phpFile], {
      env: { ...process.env, SITE_PATH: sitePath, ORDER_ID: String(orderId), BARISTA: barista ? '1' : '0' },
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
  } finally {
    fs.rmSync(phpFile, { force: true });
  }

  const inv = JSON.parse(stdout.trim());
  const widthDots = Number(process.env.PAPER_DOTS || 576);
  const { canvas, height } = renderInvoiceBitmap(inv, { widthDots, currency: process.env.CURRENCY || 'تومان' });

  const out = new Canvas(widthDots, height);
  out.getContext('2d').drawCanvas(canvas, 0, 0);
  await out.toFile(outFile);

  const label = inv.headerLines.length ? inv.headerLines[0] : 'بدون برچسب';
  console.log(`سفارش ${inv.number} | ${label} → ${outFile} (${widthDots}x${height})`);
}

main().catch((err) => {
  console.error(err.stderr ? String(err.stderr) : err.message);
  process.exit(1);
});
