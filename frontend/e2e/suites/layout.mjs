// The player is never covered and nothing scrolls sideways, at 5 window sizes, in both themes.
import { example, loadExample, openPage, reporter, shotPath, sleep } from "../lib.mjs";

const SIZES = [
  [1527, 683], // 1909×854 at 125% zoom (a real user's window)
  [1280, 600],
  [1440, 900],
  [1024, 640],
  [390, 844], // phone
];

export default async function layout(browser) {
  const { page, context, problems } = await openPage(browser);
  const { check, results } = reporter("layout");
  await loadExample(page, example("t13_n_queens")); // call stack + path: the busiest replay screen

  for (const theme of ["dark", "light"]) {
    if (theme === "light") {
      await page.click('button[aria-label="Switch to light theme"]');
      await sleep(300);
    }
    for (const [w, h] of SIZES) {
      await page.setViewport({ width: w, height: h });
      await sleep(400);
      const r = await page.evaluate(() => {
        const f = document.querySelector("footer");
        const covered = [];
        for (const id of ["Previous step", "Play", "Next step", "Timeline"]) {
          const el = f.querySelector(`[aria-label="${id}"]`);
          if (!el) continue;
          const b = el.getBoundingClientRect();
          const x = b.left + b.width / 2;
          const y = b.top + b.height / 2;
          if (y > innerHeight || y < 0) {
            covered.push(`${id}: off screen`);
            continue;
          }
          if (!f.contains(document.elementFromPoint(x, y))) covered.push(`${id}: covered`);
        }
        return { covered, side: document.documentElement.scrollWidth - innerWidth };
      });
      check(`${theme} ${w}×${h}: player controls visible and uncovered, no sideways scroll`, r.covered.length === 0 && r.side === 0, JSON.stringify(r));
      if (w === 1527 || w === 390) await page.screenshot({ path: shotPath(`layout-${theme}-${w}x${h}`) });
    }
  }

  await context.close();
  return { results, problems };
}
