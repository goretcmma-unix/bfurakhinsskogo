export default async (page) => {
  await page.setViewportSize({ width: 808, height: 632 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.fonts.ready);
  const geo = await page.evaluate(() => {
    const q = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) };
    };
    const clipped = [];
    document.querySelectorAll('h1, p, span, b, div').forEach(el => {
      if (el.children.length) return;
      if (el.scrollWidth > el.clientWidth + 2) {
        clipped.push({ text: (el.textContent || '').slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth });
      }
    });
    return {
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
      title: q('h1'),
      lede: q('.lede'),
      stats: q('.stats'),
      chips: q('.chips'),
      url: q('.url'),
      phone: q('.phone'),
      clipped,
    };
  });
  const file = 'behance/cover-808x632.png';
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: 808, height: 632 } });
  return geo;
};
