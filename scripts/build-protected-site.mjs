import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import JavaScriptObfuscator from 'javascript-obfuscator';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src-site');
const outDir = path.join(root, 'public-site');
const srcHtml = path.join(srcDir, 'index.html');
const outHtml = path.join(outDir, 'index.html');

function obfuscate(code) {
  return JavaScriptObfuscator.obfuscate(code, {
    compact: true,
    controlFlowFlattening: false,
    deadCodeInjection: false,
    debugProtection: false,
    debugProtectionInterval: 0,
    disableConsoleOutput: false,
    identifierNamesGenerator: 'hexadecimal',
    numbersToExpressions: false,
    renameGlobals: false,
    selfDefending: false,
    simplify: true,
    splitStrings: false,
    stringArray: true,
    stringArrayEncoding: [],
    stringArrayThreshold: 0.5,
    transformObjectKeys: false,
    unicodeEscapeSequence: false,
    log: false
  }).getObfuscatedCode();
}

async function copyAssets(from, to) {
  const entries = await fs.readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) {
      await fs.mkdir(target, { recursive: true });
      await copyAssets(source, target);
    } else if (entry.name !== 'index.html') {
      await fs.copyFile(source, target);
    }
  }
}

async function build() {
  let html = await fs.readFile(srcHtml, 'utf8');

  // Extract body scripts into a separate bundle so JS logic can be protected
  // while keeping the HTML content (texts, headings, meta tags) fully open.
  const bodyScripts = [];
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (!bodyMatch) throw new Error('src-site/index.html has no <body>');

  let bodyInner = bodyMatch[1].replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, attrs, code) => {
    const typeMatch = attrs.match(/type\s*=\s*["']?([^"'\s>]+)/i);
    const type = typeMatch ? typeMatch[1] : '';
    if (type && type !== 'module' && type !== 'text/javascript' && type !== 'application/javascript') return full;
    if (!code.trim()) return '';
    bodyScripts.push({ type, code });
    return '';
  });

  const bundleCode = bodyScripts
    .map((item) => (item.type === 'module' ? "'use strict';\n" : '') + item.code)
    .join('\n;\n');
  const bundleHash = crypto.createHash('sha256').update(bundleCode).digest('hex').slice(0, 10);
  const bundleName = 'bundle.js';
  const bundleUrl = `${bundleName}?v=${bundleHash}`;
  const protectedBundle = obfuscate(bundleCode);

  // Keep the real HTML content in place (indexable). Only JS logic is moved to bundle.js.
  html = html.replace(
    /<body\b([^>]*)>[\s\S]*?<\/body>/i,
    (_full, attrs) => `<body${attrs}>${bodyInner}<script src="${bundleUrl}"></script></body>`
  );

  await fs.mkdir(outDir, { recursive: true });
  await copyAssets(srcDir, outDir);
  for (const file of await fs.readdir(outDir)) {
    if (/^bundle(\.[a-f0-9]+)?\.js$/.test(file) && file !== bundleName) {
      await fs.unlink(path.join(outDir, file));
    }
  }
  await fs.writeFile(path.join(outDir, bundleName), protectedBundle, 'utf8');
  await fs.writeFile(outHtml, html, 'utf8');

  console.log(
    `build:site — scripts ${bodyScripts.length}, ` +
    `bundle ${bundleUrl}, bundle ${(Buffer.byteLength(protectedBundle) / 1024).toFixed(1)} KB, ` +
    `html ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB`
  );
}

build().catch((error) => {
  console.error('[build:site] failed:', error);
  process.exitCode = 1;
});
