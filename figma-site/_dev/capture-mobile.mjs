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
  await page.setViewportSize({ width: 390, height: 844 });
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
      contrib: r('#finances [class*="y3ydv"]'),
      finChart: r('#finances [class*="rs59n"]'),
    };
  });

  results.push(await save(page, 'mobile-hero', { x: 0, y: 0, width: 390, height: 844 }));
  const finTop = rects.finances ? rects.finances.top : 0;
  results.push(await save(page, 'mobile-finances', { x: 0, y: finTop, width: 390, height: 844 }));
  const repTop = rects.reports ? rects.reports.top : 0;
  results.push(await save(page, 'mobile-reports', { x: 0, y: repTop + 260, width: 390, height: 844 }));
  results.push(await save(page, 'mobile-impact', { x: 0, y: rects.impact ? rects.impact.top : 0, width: 390, height: 760 }));
  return { rects, results };
};
