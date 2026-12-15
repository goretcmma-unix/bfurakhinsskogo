import fs from 'node:fs';
import path from 'node:path';
const outDir = path.resolve('figma-case/assets');
fs.mkdirSync(outDir, { recursive: true });
const save = async (page, name, clip) => {
  const file = path.join(outDir, name + '.png');
  await page.screenshot({ path: file, fullPage: true, clip });
  const b = fs.readFileSync(file);
  return { name, w: b.readUInt32BE(16), h: b.readUInt32BE(20), kb: Math.round(b.length / 1024) };
};
export default async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(3000);
  const out = [];
  out.push(await save(page, 'site-fin-dashboard', { x: 0, y: 1120, width: 1440, height: 855 }));
  out.push(await save(page, 'site-fin-contrib', { x: 0, y: 1120, width: 1440, height: 260 }));
  out.push(await save(page, 'site-reports-screen', { x: 0, y: 3300, width: 1440, height: 935 }));
  out.push(await save(page, 'site-reports-head', { x: 0, y: 3069, width: 1440, height: 391 }));
  out.push(await save(page, 'site-reports-table-close', { x: 0, y: 3400, width: 1440, height: 605 }));
  return out;
};
