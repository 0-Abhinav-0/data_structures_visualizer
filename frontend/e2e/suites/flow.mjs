// Core flow: run, step, play, scrub, validation error, phone width.
import { clickByText, example, gotoStep, loadExample, openPage, reporter, renderedLineOf, shotPath, sleep, stepInfo } from "../lib.mjs";

export default async function flow(browser) {
  const { page, context, problems } = await openPage(browser);
  const { check, results } = reporter("flow");

  await loadExample(page, example("t1_array"));
  let s = await stepInfo(page);
  check("Run produces a trace starting at step 1", s.step === 1 && s.total > 1, JSON.stringify(s));

  for (let i = 0; i < 3; i++) await clickByText(page, "Next step");
  await sleep(500);
  s = await stepInfo(page);
  const cells = await page.evaluate(() =>
    [...document.querySelectorAll("section[aria-label=Visualization] .inline-flex > div")].map((d) => d.textContent),
  );
  check("Next ×3 reaches the first write (arr = 4,4,6)", s.step === 4 && JSON.stringify(cells) === JSON.stringify(["40", "41", "62"]), `${JSON.stringify(s)} ${JSON.stringify(cells)}`);
  check("The next line is highlighted in the editor", (await renderedLineOf(page, ".tl-line-next")) === s.line);
  await page.screenshot({ path: shotPath("flow-write") });

  await clickByText(page, "Play");
  await page.waitForFunction(() => {
    const f = document.querySelector("footer").dataset;
    return f.step === f.total;
  }, { timeout: 30000 });
  await sleep(300);
  const btn = await page.evaluate(() => document.querySelector('footer button[aria-label="Play"], footer button[aria-label="Pause"]').getAttribute("aria-label"));
  check("Play runs to the last step and stops", btn === "Play");

  await loadExample(page, example("t2_dp"));
  await gotoStep(page, 90);
  s = await stepInfo(page);
  check("Timeline scrub jumps to an exact step", s.step === 91, JSON.stringify(s));

  await loadExample(page, example("t6_mismatch"), { run: false });
  await clickByText(page, "Run");
  await page.waitForSelector('section[aria-label="Visualization"] [role="alert"]', { timeout: 30000 });
  const alert = await page.evaluate(() => document.querySelector('section[aria-label="Visualization"] [role="alert"]').textContent);
  check("A wrong structure type is rejected with a clear message", /dp_2d expects a 2-D container/.test(alert), alert.slice(0, 80));

  await page.setViewport({ width: 390, height: 844 });
  await sleep(400);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No sideways scroll at phone width", overflow === 0, `${overflow}px`);

  await context.close();
  return { results, problems };
}
