# print-middleware

وب‌اپ → HTTP (localhost) → ESC/POS → پرینتر حرارتی. فاکتور فارسی به‌صورت تصویر رندر می‌شود (Skia + Vazirmatn).

## توسعه (بدون پرینتر)
    npm install
    npm run emulator                 # ترمینال ۱ (TCP 9100، پیش‌نمایش http://localhost:3000)
    cp .env.example .env             # API_KEY و ALLOWED_ORIGINS را تنظیم کن
    npm start                        # ترمینال ۲
    npm run preview                  # خروجی preview.png از ظاهر فاکتور (بدون هیچ پرینتری)
    npm test

## ویندوز + پرینتر واقعی
1. Node.js 20+ LTS نصب کن.
2. پرینتر را در ویندوز نصب کن (درایور یا Generic / Text Only) و نامش را از Printers & scanners بخوان.
3. در `.env`:  PRINTER_TRANSPORT=spooler ، PRINTER_NAME="دقیقاً همان نام"  ، PAPER_DOTS=576 (۸۰mm) یا 384 (۵۸mm)
4. `powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1`
   (با هر بار login اجرا می‌شود و در صورت کرش خودکار restart می‌شود.)
5. `GET /printers` (با X-API-Key) نام پرینترهای نصب‌شده را برمی‌گرداند. `POST /print/test` فاکتور آزمایشی چاپ می‌کند.

## فایل اجرایی برای مشتری (CafePrint.exe)
مشتری به Node و cmd نیاز ندارد.

    npm run build:exe      # خروجی: dist/CafePrint.exe

- یک فایل ۸۲ مگابایتی است و Node و فونت‌ها داخلش هستند.
- `scripts/patch-gui.js` بعد از ساخت، نوع فایل را از console به GUI عوض می‌کند تا پنجرهٔ سیاه باز نشود.
- `scripts/set-icon.js` آیکن `assets/icon.ico` را داخل exe می‌گذارد. همین آیکن در Explorer، taskbar و tray دیده می‌شود.
- آیکن را از `assets/icon-source.webp` با `npm run icon` بساز (خروجی: `assets/icon.png` و `assets/icon.ico`).
- صفحهٔ وضعیت آیکن را از `/icon.png` می‌گیرد (`/favicon.ico` هم هست).
- تنظیمات: فایل `.env` کنار exe (نمونه: `dist/.env.example`). اگر نباشد، مقادیر پیش‌فرض استفاده می‌شود.
- لاگ: `%LOCALAPPDATA%\CafePrint\cafeprint.log`
- شروع خودکار با ویندوز: یک بار `CafePrint.exe --install-autostart` را اجرا کن. میان‌بر در پوشهٔ Startup ساخته می‌شود و برنامه با پارامتر `--tray` بالا می‌آید: فقط آیکن tray، بدون پنجره.
- اگر پورت اشغال باشد، پنجرهٔ وضعیت برنامهٔ در حال اجرا را باز می‌کند و خودش بسته می‌شود.
- پنجرهٔ وضعیت اندازهٔ ثابت دارد (۵۶۰×۵۴۰) و تغییر اندازه و بزرگ‌نمایی ندارد.
- دکمهٔ «اجرا در پس‌زمینه» پنجره را می‌بندد ولی سرویس روشن می‌ماند؛ آیکن CafePrint در tray ویندوز می‌ماند.
  با دوبار کلیک روی آیکن یا «نمایش پنجره» پنجره باز می‌شود و با «خروج کامل» سرویس بسته می‌شود.
  برای خاموش کردن آیکن tray:  `CAFEPRINT_NO_TRAY=1` در `.env`.

### سایت روی هاست (حالت اصلی برای مشتری)
سرور سایت به کامپیوتر کافه دسترسی ندارد، پس چاپ از مرورگر انجام می‌شود:

1. داشبورد مدیر فاکتور آماده را از سرور می‌گیرد (`admin/dashboard.php` → `action=print_payload`).
2. همان صفحه، فاکتور را با `assets/js/print-bridge.js` به `http://127.0.0.1:17777` می‌فرستد.
3. واسط آن را تبدیل به عکس و روی پرینتر چاپ می‌کند.

تنظیمات لازم در `.env` کنار exe:
- `API_KEY` باید همان مقدار `api_key` در `config/printer_bridge.txt` سایت باشد.
- `ALLOWED_ORIGINS` باید آدرس دقیق سایت باشد، مثلاً `https://soudad.menucafe.ir`.

مرورگر ابتدا `OPTIONS` (preflight) می‌فرستد؛ واسط آن را جواب می‌دهد و هدر `Access-Control-Allow-Private-Network` را برمی‌گرداند. اگر این هدر نباشد، Chrome اجازهٔ اتصال صفحهٔ https به localhost را نمی‌دهد.

> مسیر قدیمی (PHP → `127.0.0.1`) فقط وقتی کار می‌کند که سایت روی همان کامپیوتر باشد؛ حالا فقط پشتیبان است.

## اتصال به سایت کافه۳۶۰ (لوکال)
1. سرویس را بالا بیاور: `npm start` (مقادیر از `.env` خوانده می‌شوند و بر متغیرهای شل اولویت دارند).
2. در پروژهٔ سایت فایل `config/printer_bridge.txt` بساز:

       {"url":"http://127.0.0.1:17777","api_key":"<همان API_KEY از .env>"}

3. از این به بعد رسید سفارش‌های سایت (`/api/order`، چاپ دستی داشبورد و مدیریت) به همین سرویس می‌رود؛ چاپ مستقیم با IP پرینتر غیرفعال می‌شود.
   - رسید مشتری: فاکتور با قیمت‌ها.
   - رسید باریستا: همان اقلام بدون قیمت (`hidePrices`).
4. برای برگشت به چاپ مستقیم، فایل `config/printer_bridge.txt` را پاک کن.
5. دادهٔ نمونهٔ `/print/test` و `npm run preview` فاکتور «کافه سودآد» است.
6. برای دیدن فاکتور **آخرین سفارش واقعی سایت** به‌صورت PNG (بدون چاپ):

       npm run preview-order                  نسخه‌ی مشتری، آخرین سفارش
       npm run preview-order -- --order=5     یک سفارش خاص
       npm run preview-order -- --barista      رسید باریستا (بدون قیمت)
       npm run preview-order -- --out=a.png   نام فایل خروجی

   داده را خود سایت می‌سازد (`includes/PrintBridge.php`)، پس همان رسیدی است که چاپ می‌شود. اگر مسیر سایت یا PHP فرق دارد: `CAFE360_PATH` و `PHP_BIN`.

> emulator تصویر رستر (`GS v 0`) را رسم نمی‌کند، پس در صفحهٔ `http://localhost:3000` متن فاکتور دیده نمی‌شود. برای دیدن ظاهر واقعی فاکتور از `npm run preview` (فایل `preview.png`) استفاده کن.

## API
- GET  /health
- GET  /printers            فهرست پرینترهای ویندوز (برای انتخاب نام در حالت USB)
- POST /print/invoice       { shopName, headerLines[], number, date (ISO یا متن), customer, items[{name,qty,price}], discount, tax, total, currency, footer, barcode, cut, printer }
- POST /print/test
- POST /print/raw           { dataBase64 }

### چند پرینتر (رسید مشتری، بار گرم، بار سرد، آشپزخانه)
هر فاکتور می‌تواند مقصد خودش را داشته باشد:
- `printer: { "transport": "tcp", "host": "192.168.1.50", "port": 9100 }` → پرینتر شبکه
- `printer: { "transport": "spooler", "printerName": "EPSON TM-T20" }` → پرینتر نصب‌شدهٔ ویندوز (USB). اگر `printerName` خالی باشد از `PRINTER_NAME` فایل `.env` استفاده می‌شود. سایت در حالت USB نام پرینتر را از فهرست `/printers` می‌گیرد و همراه هر رسید می‌فرستد، پس عوض کردن `.env` لازم نیست.
- `cut: false` → بدون دستور برش.

اگر فیلد `printer` نباشد، مقصد پیش‌فرض `.env` استفاده می‌شود.

تاریخ ISO به شمسی تبدیل می‌شود. اعداد و جداکننده‌های هزارگان فارسی هستند.

### صفحهٔ وضعیت
با اجرای `CafePrint.exe` یک صفحه در مرورگر پیش‌فرض باز می‌شود (`http://127.0.0.1:17777/`).
مشتری از آنجا می‌فهمد برنامه روشن است، پرینتر چه چیزی تنظیم شده، چه تعداد رسید چاپ شده و آخرین چاپ کِی بوده.
دو دکمه دارد: «چاپ آزمایشی» و «بستن برنامه».
برای بستن باز شدن خودکار مرورگر: در `.env` مقدار `CAFEPRINT_NO_BROWSER=1` را بگذار.
وضعیت خام: `GET /status`. چاپ آزمایشی: `POST /print/test` (با `X-API-Key`).

### جلوگیری از چاپ تکراری
اگر فاکتور فیلد `printId` داشته باشد، واسط آن را برای `DUPLICATE_WINDOW_MS` (پیش‌فرض ۱۲۰ ثانیه) یاد می‌کند و تکرار همان شناسه را چاپ نمی‌کند (پاسخ: `{"ok":true,"duplicate":true}`).
سایت برای هر **کلیک چاپ** یک توکن تازه می‌سازد و `printId` را `توکن-customer`، `توکن-hot_bar`، `توکن-cold_bar` یا `توکن-kitchen` می‌فرستد. مرورگر و مسیر پشتیبان سرور همان توکن را می‌فرستند، پس فقط یک بار چاپ می‌شود. کلیک بعدی توکن تازه دارد و دوباره چاپ می‌شود (چاپ دوبارهٔ عمدی کار می‌کند).

## تنظیم کیفیت چاپ
اگر چاپ کمرنگ یا پررنگ بود THRESHOLD را (۰–۲۵۵) تغییر بده؛ عدد بالاتر = پررنگ‌تر.
