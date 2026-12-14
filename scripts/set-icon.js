'use strict';
// Replaces the icon of dist/CafePrint.exe with assets/icon.ico, so Windows shows
// our icon in Explorer, on the taskbar and in the tray (tray icon is read from
// the exe with ExtractAssociatedIcon).
const fs = require('node:fs');
const path = require('node:path');
const ResEdit = require('resedit');

const root = path.join(__dirname, '..');
const exeFile = process.argv[2] || path.join(root, 'dist', 'CafePrint.exe');
const icoFile = path.join(root, 'assets', 'icon.ico');

if (!fs.existsSync(exeFile)) {
  console.error('missing exe: ' + exeFile);
  process.exit(1);
}
if (!fs.existsSync(icoFile)) {
  console.error('missing ' + icoFile + ' (run: node scripts/make-icon.js)');
  process.exit(1);
}

const exe = ResEdit.NtExecutable.from(fs.readFileSync(exeFile), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const icons = ResEdit.Data.IconFile.from(fs.readFileSync(icoFile));

const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const target = groups[0] || { id: 1, lang: 1033, icons: [] };
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  target.id,
  target.lang,
  icons.icons.map((icon) => icon.data)
);
res.outputResource(exe);
fs.writeFileSync(exeFile, Buffer.from(exe.generate()));
console.log(`icon set on ${exeFile} (group ${target.id}, ${icons.icons.length} sizes)`);
