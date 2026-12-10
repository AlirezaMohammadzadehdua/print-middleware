'use strict';
const GS = 0x1d;

/**
 * RGBA pixels -> ESC/POS "GS v 0" raster commands, split into bands so that
 * printers with small receive buffers don't choke on one giant image.
 * width must be a multiple of 8.
 */
function toRasterCommands(rgba, width, height, { threshold = 140, bandRows = 256 } = {}) {
  if (width % 8) throw new Error('width must be a multiple of 8');
  const bytesPerRow = width / 8;
  const out = [];
  for (let y0 = 0; y0 < height; y0 += bandRows) {
    const rows = Math.min(bandRows, height - y0);
    const header = Buffer.from([GS, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows & 0xff, rows >> 8]);
    const data = Buffer.alloc(bytesPerRow * rows);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < width; x++) {
        const i = ((y0 + y) * width + x) * 4;
        const a = rgba[i + 3] / 255;
        // composite on white, then luminance
        const lum = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a + 255 * (1 - a);
        if (lum < threshold) data[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
    out.push(header, data);
  }
  return Buffer.concat(out);
}
module.exports = { toRasterCommands };
