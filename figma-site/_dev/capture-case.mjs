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
  const results = [];

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(3000);
  const rects = await page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { top: Math.round(b.top + scrollY), h: Math.round(b.height) };
    };
    return {
      vw: innerWidth,
      docH: document.documentElement.scrollHeight,
      about: r('#about'),
      finances: r('#finances'),
      impact: r('#impact'),
      reports: r('#reports'),
      header: r('header'),
      finHead: r('#finances header'),
      finBody: r('#finances > div'),
    };
  });

  // full page width crop bands, coordinates are page pixels
  results.push(await save(page, 'site-hero', { x: 0, y: 0, width: 1440, height: 753 }));
  results.push(await save(page, 'site-finances', { x: 0, y: 853, width: 1440, height: 1120 }));
  results.push(await save(page, 'site-finances-chart', { x: 0, y: 1370, width: 1440, height: 688 }));
  results.push(await save(page, 'site-impact', { x: 0, y: 2058, width: 1440, height: 911 }));
  results.push(await save(page, 'site-reports', { x: 0, y: 2969, width: 1440, height: 900 }));
  results.push(await save(page, 'site-reports-table', { x: 0, y: 3560, width: 1440, height: 900 }));
  return { rects, results };
};
