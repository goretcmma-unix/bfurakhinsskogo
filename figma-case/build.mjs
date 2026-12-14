import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const srcPath = resolve(root, 'index.src.html');
const outPath = resolve(root, 'index.html');

let html = readFileSync(srcPath, 'utf8');

// 1. Inline the embedded Inter font faces (same files the frozen snapshot uses).
const fontsCss = readFileSync(resolve(root, 'fonts.css'), 'utf8');
const linkTag = '<link rel="stylesheet" href="fonts.css">';
if (!html.includes(linkTag)) throw new Error('fonts.css link not found in index.src.html');
html = html.replace(linkTag, '<style>\n' + fontsCss + '\n</style>');

// 2. Inline every local asset so the .html is self-contained for html.to.design File import.
const missing = [];
const used = [];
html = html.replace(/src="(assets\/[^"]+)"/g, (m, rel) => {
  const file = resolve(root, rel);
  if (!existsSync(file)) {
    missing.push(rel);
    return m;
  }
  const b64 = readFileSync(file).toString('base64');
  used.push(rel);
  return `src="data:image/png;base64,${b64}"`;
});
if (missing.length) throw new Error('Missing assets: ' + missing.join(', '));

writeFileSync(outPath, html, 'utf8');
const kb = Math.round(statSync(outPath).size / 1024);
console.log(`built ${outPath}`);
console.log(`inlined ${used.length} images: ${[...new Set(used)].join(', ')}`);
console.log(`size ${kb} KB`);
