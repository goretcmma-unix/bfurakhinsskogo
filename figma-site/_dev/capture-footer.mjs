import fs from 'node:fs';
import path from 'node:path';
const outDir = path.resolve('figma-case/assets');
fs.mkdirSync(outDir, { recursive: true });
export default async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(2500);
  const file = path.join(outDir, 'site-footer.png');
  await page.screenshot({ path: file, fullPage: true, clip: { x: 0, y: 5110, width: 1440, height: 551 } });
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};
