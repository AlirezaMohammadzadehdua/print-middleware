'use strict';
const ESC = 0x1b, GS = 0x1d, LF = 0x0a;

/** Minimal ESC/POS command builder. Text is ASCII-only for now (see README: Persian). */
class Receipt {
  constructor() { this.chunks = []; this.replacedChars = 0; }

  raw(...bytes) { this.chunks.push(Buffer.from(bytes)); return this; }
  buf(b) { this.chunks.push(b); return this; }

  text(s = '') {
    const clean = String(s)
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7e]/g, () => { this.replacedChars++; return '?'; });
    this.chunks.push(Buffer.from(clean, 'ascii'));
    return this;
  }
  line(s = '') { return this.text(s).raw(LF); }

  init()            { return this.raw(ESC, 0x40); }                       // ESC @
  align(a)          { return this.raw(ESC, 0x61, { l: 0, c: 1, r: 2 }[a] ?? 0); }
  bold(on)          { return this.raw(ESC, 0x45, on ? 1 : 0); }
  size(w = 1, h = 1){ return this.raw(GS, 0x21, ((w - 1) << 4) | (h - 1)); }
  feed(n = 1)       { return this.raw(ESC, 0x64, n); }
  cut()             { return this.feed(3).raw(GS, 0x56, 0x42, 0x00); }   // feed + partial cut

  barcode128(data) {
    const payload = Buffer.from('{B' + String(data).replace(/[^\x20-\x7e]/g, ''), 'ascii');
    return this
      .raw(GS, 0x68, 80)   // height
      .raw(GS, 0x77, 2)    // module width
      .raw(GS, 0x48, 2)    // HRI text below
      .raw(GS, 0x6b, 73, payload.length)
      .buf(payload);
  }

  build() { return Buffer.concat(this.chunks); }
}
module.exports = { Receipt };
