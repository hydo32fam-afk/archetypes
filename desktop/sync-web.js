const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DEST = path.join(__dirname, 'web');

function copyRecursive(src, dst) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

if (fs.existsSync(DEST)) {
  fs.rmSync(DEST, { recursive: true, force: true });
}
fs.mkdirSync(DEST, { recursive: true });

for (const f of ['index.html', 'style.css', 'manifest.json', 'sw.js', 'version.json']) {
  copyRecursive(path.join(ROOT, f), path.join(DEST, f));
}
for (const d of ['src', 'assets']) {
  copyRecursive(path.join(ROOT, d), path.join(DEST, d));
}
console.log('[sync-web] Synced latest game files into desktop/web');
