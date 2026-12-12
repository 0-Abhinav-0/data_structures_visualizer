// Code ↔ visualization sync, resizable split, font size, input auto-collapse.
import { clickByText, example, loadExample, openPage, reporter, renderedLineOf, sleep, stepInfo } from "../lib.mjs";

export default async function sync(browser) {
  const { page, context, problems } = await openPage(browser, { width: 1527, height: 683 });
  const { check, results } = reporter("sync");
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".monaco-editor .view-lines");

  await loadExample(page, example("t1_array"));
  const stdinOpen = () => page.evaluate(() => Boolean(document.querySelector('textarea[placeholder="program input"]')));
  check("Input panel collapses during replay", !(await stdinOpen()));

  let consistent = 0;
  for (let i = 0; i < 8; i++) {
    await clickByText(page, "Next step");
    await sleep(250);
    const s = await stepInfo(page);
    const story = await page.evaluate(() => document.querySelector('[aria-live="polite"]')?.textContent ?? "");
    const ranStory = Number((story.match(/Line (\d+) ran/) || [])[1]);
    const next = await renderedLineOf(page, ".tl-line-next");
    const ran = await renderedLineOf(page, ".tl-line-ran");
    if (next === s.line && ran === ranStory) consistent++;
  }
  check("'ran' / 'next' markers match the trace when stepping", consistent === 8, `${consistent}/8`);

  await clickByText(page, "Play");
  let playing = 0;
  for (let i = 0; i < 6; i++) {
    await sleep(240);
    // one evaluate = one consistent snapshot (no step change in between)
    const same = await page.evaluate(() => {
      const line = Number(document.querySelector("footer").dataset.line);
      const hl = document.querySelector(".tl-line-next");
      if (!hl) return false;
      const r = hl.getBoundingClientRect();
      const n = [...document.querySelectorAll(".margin-view-overlays .line-numbers")].find((x) => Math.abs(x.getBoundingClientRect().top - r.top) < 3);
      return Boolean(n) && Number(n.textContent) === line;
    });
    if (same) playing++;
  }
  check("'next' marker stays in sync while playing", playing === 6, `${playing}/6`);

  const fs = () => page.evaluate(() => getComputedStyle(document.querySelector(".monaco-editor .view-line")).fontSize);
  const before = await fs();
  await clickByText(page, "Larger code text");
  await clickByText(page, "Larger code text");
  await sleep(300);
  check("A+ enlarges the code text", parseFloat(await fs()) === parseFloat(before) + 2, `${before} → ${await fs()}`);

  const codeW = () => page.evaluate(() => Math.round(document.querySelector('section[aria-label="Code"]').getBoundingClientRect().width));
  const w0 = await codeW();
  const box = await (await page.$('[role="separator"]')).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 100, { steps: 8 });
  await page.mouse.up();
  await sleep(300);
  const w1 = await codeW();
  const saved = await page.evaluate(() => localStorage.getItem("tracelab.splitPct"));
  check("Dragging the divider resizes the code column and is remembered", w1 > w0 + 200 && Boolean(saved), `${w0} → ${w1} (saved ${saved}%)`);

  await clickByText(page, "Edit");
  await sleep(300);
  check("Input panel reopens on Edit", await stdinOpen());

  await context.close();
  return { results, problems };
}
