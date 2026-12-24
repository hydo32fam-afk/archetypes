const fs = require('fs');
const path = require('path');

const pkgPath = path.join(__dirname, 'package.json');
const verPath = path.join(__dirname, '..', 'version.json');
const htmlPath = path.join(__dirname, '..', 'index.html');

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const cur = pkg.version || '1.0.0';
const parts = cur.split('.').map((n) => parseInt(n, 10) || 0);
const autoNext = `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
const nextVer = (process.argv[2] || '').trim() || autoNext;

pkg.version = nextVer;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
fs.writeFileSync(verPath, JSON.stringify({ version: nextVer }, null, 2) + '\n', 'utf8');

let html = fs.readFileSync(htmlPath, 'utf8');
html = html.replace(/(id="app-version-badge"[^>]*>)v[\d.]+(<\/div>)/, `$1v${nextVer}$2`);
fs.writeFileSync(htmlPath, html, 'utf8');

console.log(`[bump-version] Updated version: ${cur} -> ${nextVer}`);
