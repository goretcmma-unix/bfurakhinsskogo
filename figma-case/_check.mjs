export default async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.fonts.ready);
  const out = await page.evaluate(() => {
    const problems = [];
    const slides = Array.from(document.querySelectorAll('.slide'));
    slides.forEach((s, idx) => {
      const sr = s.getBoundingClientRect();
      const foot = s.querySelector('.s-foot');
      const footTop = foot.getBoundingClientRect().top;
      // anything that visually crosses the footer line
      s.querySelectorAll('*').forEach(el => {
        const b = el.getBoundingClientRect();
        if (b.width === 0 && b.height === 0) return;
        if (el === s || el.contains(foot)) return;
        if (el.closest('.s-foot')) return;
        if (b.bottom > footTop + 0.5) {
          problems.push({ slide: idx + 1, kind: 'below-footer', cls: (el.className || el.tagName).toString().slice(0, 42), bottom: Math.round(b.bottom), footTop: Math.round(footTop) });
        }
        if (b.right > sr.right + 0.5 || b.left < sr.left - 0.5) {
          problems.push({ slide: idx + 1, kind: 'overflow-x', cls: (el.className || el.tagName).toString().slice(0, 42), left: Math.round(b.left), right: Math.round(b.right) });
        }
      });
      s.querySelectorAll('h1,h2,h3,p,span,b,strong').forEach(el => {
        if (el.scrollWidth > el.clientWidth + 2) {
          problems.push({ slide: idx + 1, kind: 'text-clip-x', text: (el.innerText || '').slice(0, 36), sw: el.scrollWidth, cw: el.clientWidth });
        }
      });
      const scrollIssues = Array.from(s.querySelectorAll('*')).filter(el => {
        const cs = getComputedStyle(el);
        return (cs.overflow === 'hidden' || cs.overflowY === 'hidden') && el.scrollHeight > el.clientHeight + 2;
      }).map(el => ({ cls: (el.className || el.tagName).toString().slice(0, 40), sh: el.scrollHeight, ch: el.clientHeight }));
      if (scrollIssues.length) problems.push({ slide: idx + 1, kind: 'hidden-overflow', scrollIssues });
    });
    return { docH: document.documentElement.scrollHeight, count: problems.length, problems: problems.slice(0, 40) };
  });
  return out;
};
