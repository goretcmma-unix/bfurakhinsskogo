import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('figma-case/assets');
fs.mkdirSync(outDir, { recursive: true });

const savePage = async (page, name, clip) => {
  const file = path.join(outDir, name + '.png');
  await page.screenshot({ path: file, fullPage: true, clip });
  const b = fs.readFileSync(file);
  return { name, w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};

export default async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(2500);

  const results = [];
  const dialogs = await page.$$('[role="dialog"]');
  let picked = null;
  for (const d of dialogs) {
    const text = (await d.innerText()).trim();
    if (text.length > 30) { picked = d; break; }
  }
  if (picked) {
    const box = await picked.boundingBox();
    const name = box && box.width > 600 ? 'modal-legal' : 'modal-donate';
    const file = path.join(outDir, name + '.png');
    await picked.screenshot({ path: file });
    const b = fs.readFileSync(file);
    results.push({ name, box, w: b.readUInt32BE(16), h: b.readUInt32BE(20) });
  } else {
    results.push({ error: 'no visible dialog' });
  }
  return { results };
};
