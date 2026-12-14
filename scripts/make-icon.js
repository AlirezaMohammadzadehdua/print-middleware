'use strict';
// Builds assets/icon.png and assets/icon.ico from assets/icon-source.webp.
// The source is a rounded dark badge on a white sheet with a soft shadow, so we
// find the badge, crop to it and clip rounded corners with transparency.
const fs = require('node:fs');
const path = require('node:path');
const { Canvas, Image } = require('skia-canvas');

const root = path.join(__dirname, '..');
const srcFile = path.join(root, 'assets', 'icon-source.webp');
const pngFile = path.join(root, 'assets', 'icon.png');
const icoFile = path.join(root, 'assets', 'icon.ico');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

function badgeBox(image) {
  const canvas = new Canvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, image.width, image.height);
  let left = image.width;
  let top = image.height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const i = (y * image.width + x) * 4;
      // Only the navy badge is this dark; the white sheet and its shadow are not.
      if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 110) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right <= left) throw new Error('badge not found in ' + srcFile);
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

function render(image, box, size) {
  const canvas = new Canvas(size, size);
  const ctx = canvas.getContext('2d');
  const r = size * 0.225;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(size, 0, size, size, r);
  ctx.arcTo(size, size, 0, size, r);
  ctx.arcTo(0, size, 0, 0, r);
  ctx.arcTo(0, 0, size, 0, r);
  ctx.closePath();
  ctx.clip();
  const side = Math.max(box.w, box.h);
  const dx = box.x - (side - box.w) / 2;
  const dy = box.y - (side - box.h) / 2;
  ctx.drawImage(image, dx, dy, side, side, 0, 0, size, size);
  return canvas.toBufferSync('png');
}

function ico(frames) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2); // 1 = icon
  head.writeUInt16LE(frames.length, 4);
  const dir = Buffer.alloc(16 * frames.length);
  let offset = head.length + dir.length;
  frames.forEach((f, i) => {
    const e = i * 16;
    dir[e] = f.size >= 256 ? 0 : f.size;
    dir[e + 1] = f.size >= 256 ? 0 : f.size;
    dir[e + 2] = 0;
    dir[e + 3] = 0;
    dir.writeUInt16LE(1, e + 4); // planes
    dir.writeUInt16LE(32, e + 6); // bits per pixel
    dir.writeUInt32LE(f.png.length, e + 8);
    dir.writeUInt32LE(offset, e + 12);
    offset += f.png.length;
  });
  return Buffer.concat([head, dir, ...frames.map((f) => f.png)]);
}

const image = new Image();
image.src = fs.readFileSync(srcFile);
const box = badgeBox(image);
const png = render(image, box, 512);
fs.writeFileSync(pngFile, png);
fs.writeFileSync(icoFile, ico(SIZES.map((size) => ({ size, png: render(image, box, size) }))));
console.log(`badge ${box.w}x${box.h} at ${box.x},${box.y} -> icon.png 512, icon.ico ${SIZES.join('/')}`);
