'use strict';
// Switches a Windows .exe from the console subsystem to the GUI subsystem, so
// double-clicking CafePrint.exe does not open a black console window.
const fs = require('node:fs');

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/patch-gui.js dist/CafePrint.exe');
  process.exit(1);
}

const buf = fs.readFileSync(file);
if (buf.toString('ascii', 0, 2) !== 'MZ') {
  console.error('not a Windows executable');
  process.exit(1);
}

const peOffset = buf.readUInt32LE(0x3c);
if (buf.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
  console.error('PE header not found');
  process.exit(1);
}

const optional = peOffset + 24;
const magic = buf.readUInt16LE(optional);
// 0x20b = PE32+ (64-bit), 0x10b = PE32
const subsystemOffset = optional + (magic === 0x20b ? 0x44 : 0x5c);
const before = buf.readUInt16LE(subsystemOffset);
if (before !== 3 && before !== 2) {
  console.error(`unexpected subsystem value ${before}; nothing changed`);
  process.exit(1);
}

buf.writeUInt16LE(2, subsystemOffset); // 2 = IMAGE_SUBSYSTEM_WINDOWS_GUI
fs.writeFileSync(file, buf);
console.log(`subsystem ${before} -> 2 (console -> GUI)`);
