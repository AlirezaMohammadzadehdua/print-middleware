'use strict';
// یک رسید با هر شناسه فقط یک بار چاپ می‌شود.
// مرورگر و مسیر پشتیبان همان شناسه را می‌فرستند، پس پاسخ دیررس چاپ دوم نمی‌سازد.

function createDedupe({ ttlMs = 120000, now = Date.now } = {}) {
  const seen = new Map();

  return {
    /** true = تازه است (چاپ شود)، false = قبلاً چاپ شده */
    claim(key) {
      if (!key) return true; // بدون شناسه محدودیتی نیست
      const t = now();
      for (const [k, at] of seen) {
        if (t - at > ttlMs) seen.delete(k);
      }
      if (seen.has(key)) return false;
      seen.set(key, t);
      return true;
    },
  };
}

module.exports = { createDedupe };
