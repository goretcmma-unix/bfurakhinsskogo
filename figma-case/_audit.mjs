import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('figma-case/preview');
fs.mkdirSync(outDir, { recursive: true });

export default async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.fonts.ready);

  const audit = await page.evaluate(() => {
    const slides = Array.from(document.querySelectorAll('.slide'));
    const bad = [];
    const summary = slides.map((s, i) => {
      const r = s.getBoundingClientRect();
      const body = s.querySelector('.s-body, .cover');
      const bodyR = body ? body.getBoundingClientRect() : null;
      const foot = s.querySelector('.s-foot');
      let maxBottom = r.top;
      s.querySelectorAll('*').forEach(el => {
        const b = el.getBoundingClientRect();
        if (b.width === 0 && b.height === 0) return;
        if (b.bottom > maxBottom) maxBottom = b.bottom;
      });
      const imgs = Array.from(s.querySelectorAll('img')).map(img => ({ ok: img.complete && img.naturalWidth > 0, w: img.naturalWidth, h: img.naturalHeight, cls: img.className }));
      const overflowX = Array.from(s.querySelectorAll('*')).filter(el => {
        const b = el.getBoundingClientRect();
        return b.right > r.right + 1 || b.left < r.left - 1;
      }).map(el => ({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 40), left: Math.round(el.getBoundingClientRect().left), right: Math.round(el.getBoundingClientRect().right) })).slice(0, 6);
      const textClip = Array.from(s.querySelectorAll('h1,h2,h3,p,span,b')).filter(el => el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2).map(el => ({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 30), text: (el.innerText || '').slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight })).slice(0, 6);
      if (overflowX.length) bad.push({ slide: i + 1, overflowX });
      if (textClip.length) bad.push({ slide: i + 1, textClip });
      if (imgs.some(x => !x.ok)) bad.push({ slide: i + 1, brokenImgs: imgs.filter(x => !x.ok) });
      return {
        i: i + 1,
        top: Math.round(r.top + scrollY),
        w: Math.round(r.width),
        h: Math.round(r.height),
        bodyH: bodyR ? Math.round(bodyR.height) : null,
        bodyScrollH: body ? body.scrollHeight : null,
        footTop: foot ? Math.round(foot.getBoundingClientRect().top + scrollY) : null,
        maxBottom: Math.round(maxBottom + scrollY),
        imgs,
      };
    });
    return { docH: document.documentElement.scrollHeight, summary, bad };
  });

  const slides = await page.$$('.slide');
  const files = [];
  for (let i = 0; i < slides.length; i++) {
    const file = path.join(outDir, `slide-${String(i + 1).padStart(2, '0')}.png`);
    await slides[i].screenshot({ path: file });
    const b = fs.readFileSync(file);
    files.push({ file: path.basename(file), w: b.readUInt32BE(16), h: b.readUInt32BE(20) });
  }
  const full = path.resolve('figma-case/preview.png');
  await page.screenshot({ path: full, fullPage: true });

  return { audit, files };
};
