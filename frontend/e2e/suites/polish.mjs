// Phase 5: keyboard, jump-to-step, theme, export, error states.
import { clickByText, decoLines, example, loadExample, openPage, reporter, shotPath, sleep, stepInfo, waitForTrace } from "../lib.mjs";

const press = async (page, key, mods = []) => {
  for (const m of mods) await page.keyboard.down(m);
  await page.keyboard.press(key);
  for (const m of mods.reverse()) await page.keyboard.up(m);
  await sleep(150);
};
const blurAll = (page) => page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
const monacoBg = (page) => page.evaluate(() => getComputedStyle(document.querySelector(".monaco-editor .monaco-editor-background, .monaco-editor-background")).backgroundColor);

export default async function polish(browser) {
  const { page, context, problems } = await openPage(browser);
  const { check, results } = reporter("polish");
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".monaco-editor .view-lines");

  // ---------- keyboard ----------
  await loadExample(page, example("t1_array"));
  const total = (await stepInfo(page)).total;
  await blurAll(page);
  await press(page, "ArrowRight");
  await press(page, "ArrowRight");
  check("→ steps forward", (await stepInfo(page)).step === 3);
  await press(page, "ArrowLeft");
  check("← steps back", (await stepInfo(page)).step === 2);
  await press(page, "End");
  check("End jumps to the last step", (await stepInfo(page)).step === total);
  await press(page, "Home");
  check("Home jumps to the first step", (await stepInfo(page)).step === 1);
  await press(page, "ArrowRight", ["Shift"]);
  check("Shift+→ moves 10 steps", (await stepInfo(page)).step === 11);
  await press(page, " ");
  const playingLabel = await page.evaluate(() => document.querySelector('footer button[aria-label="Pause"]') !== null);
  await press(page, " ");
  const pausedLabel = await page.evaluate(() => document.querySelector('footer button[aria-label="Play"]') !== null);
  check("Space plays and pauses", playingLabel && pausedLabel);

  // never while typing / in the editor
  await press(page, "Home");
  await page.click('footer input[aria-label^="Jump to step"]');
  await press(page, "ArrowRight");
  check("Arrow keys are ignored while typing in a field", (await stepInfo(page)).step === 1);
  await page.click(".monaco-editor .view-lines");
  await press(page, "ArrowRight");
  await press(page, "End");
  check("Arrow/End keys are ignored inside the code editor", (await stepInfo(page)).step === 1);

  // ---------- jump to step ----------
  const jump = 'footer input[aria-label^="Jump to step"]';
  await page.click(jump, { clickCount: 3 });
  await page.keyboard.type("7");
  await page.keyboard.press("Enter");
  await sleep(250);
  check("Typing 7 + Enter jumps to step 7", (await stepInfo(page)).step === 7);
  await page.click(jump, { clickCount: 3 });
  await page.keyboard.type("999");
  await page.keyboard.press("Enter");
  await sleep(250);
  check("An over-range step clamps to the last step", (await stepInfo(page)).step === total);
  await page.click(jump, { clickCount: 3 });
  await page.keyboard.type("3");
  await page.keyboard.press("Escape");
  await sleep(250);
  const shown = await page.$eval(jump, (el) => el.value);
  check("Escape cancels the jump", (await stepInfo(page)).step === total && shown === String(total), `step ${(await stepInfo(page)).step}, field "${shown}"`);

  // ---------- shortcut help ----------
  await page.click('footer button[aria-label="Keyboard shortcuts"]');
  await sleep(200);
  const help = await page.evaluate(() => document.querySelector('[role="dialog"][aria-label="Keyboard shortcuts"]')?.textContent ?? "");
  check("The shortcut help lists the keys", /Space/.test(help) && /Home \/ End/.test(help));
  await press(page, "Escape");
  check("Escape closes the shortcut help", (await page.$('[role="dialog"][aria-label="Keyboard shortcuts"]')) === null);

  // ---------- theme ----------
  const isDark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));
  check("Dark theme is the default", await isDark());
  const darkBg = await monacoBg(page);
  await page.click('button[aria-label="Switch to light theme"]');
  await sleep(400);
  check("The toggle switches to light", !(await isDark()));
  const lightBg = await monacoBg(page);
  check("The code editor follows the theme", lightBg === "rgb(255, 255, 255)" && darkBg !== lightBg, `${darkBg} → ${lightBg}`);
  await page.reload({ waitUntil: "domcontentloaded" });
  const earlyDark = await isDark(); // before React hydrates: set by the boot script
  await page.waitForSelector(".monaco-editor .view-lines");
  await sleep(300);
  check("Light is remembered with no dark flash on reload", !earlyDark && !(await isDark()));
  await loadExample(page, example("t2_dp"));
  await page.keyboard.press("End");
  await sleep(500);
  await page.screenshot({ path: shotPath("polish-light-dp") });
  await loadExample(page, example("t13_n_queens"));
  await page.evaluate(() => {
    const r = document.querySelector('footer input[type="range"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, "60");
    r.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await sleep(500);
  await page.screenshot({ path: shotPath("polish-light-queens") });
  await page.click('button[aria-label="Switch to dark theme"]');
  await sleep(300);
  check("The toggle switches back to dark", await isDark());

  // ---------- export ----------
  await page.evaluate(() => {
    window.__exported = null;
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      blob.text().then((t) => (window.__exported = t));
      return orig(blob);
    };
  });
  await clickByText(page, "Export trace as JSON");
  await page.waitForFunction(() => window.__exported !== null, { timeout: 10000 });
  const exported = JSON.parse(await page.evaluate(() => window.__exported));
  const info = await stepInfo(page);
  check(
    "Export downloads the request + every step as versioned JSON",
    exported.format === "tracelab-trace" && exported.version === 1 && exported.response.steps.length === info.total && exported.request.source === example("t13_n_queens").source,
    `${exported.format} v${exported.version}, ${exported.response.steps.length} steps`,
  );

  // ---------- error states ----------
  // compile errors: every line linked and marked. Start from a clean setup:
  // no structures and no views, so validation passes and the compiler runs.
  await loadExample(page, example("t1_array"), { run: false });
  await page.click('button[title="Remove"]');
  await sleep(200);
  await page.evaluate(() => {
    window.monaco.editor.getModels()[0].setValue(
      "#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n    int a = 5\n    int b = 6;\n    undefined_function(b);\n    return 0;\n}\n",
    );
  });
  await sleep(300);
  await clickByText(page, "Run");
  await page.waitForSelector('section[aria-label="Visualization"] [role="alert"]', { timeout: 60000 });
  await sleep(300);
  const rows = await page.evaluate(() => [...document.querySelectorAll('section[aria-label="Visualization"] [role="alert"] li button')].map((b) => Number(b.textContent.slice(1))));
  const marked = (await decoLines(page, "tl-line-error")).sort();
  check("Compile errors: each problem links to its line", rows.length >= 2, JSON.stringify(rows));
  check("Compile errors: every reported line is marked red", JSON.stringify([...new Set(rows)].sort()) === JSON.stringify(marked), `${JSON.stringify(rows)} vs ${JSON.stringify(marked)}`);
  await page.screenshot({ path: shotPath("polish-compile-errors") });

  // a truncated trace says so
  await loadExample(page, example("t1_array"), { run: false });
  await page.evaluate(() => {
    const adv = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Advanced");
    adv.click();
  });
  await sleep(250);
  await page.evaluate(() => {
    const label = [...document.querySelectorAll("span")].find((s) => s.textContent === "max steps");
    const input = label.closest("div.space-y-1\\.5").querySelector("input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "5");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await clickByText(page, "Run");
  await waitForTrace(page);
  await sleep(300);
  const note = await page.evaluate(() => document.querySelector('section[aria-label="Visualization"] [role="status"]')?.textContent ?? "");
  check("A trace cut by max steps shows a plain notice", /5-step limit/.test(note) && /Showing the first/.test(note), note.slice(0, 120));
  await page.screenshot({ path: shotPath("polish-truncated") });

  // a timeout gets the run-error banner, not a second notice
  await loadExample(page, example("t7_timeout"));
  await sleep(300);
  const tle = await page.evaluate(() => ({
    alert: document.querySelector('section[aria-label="Visualization"] [role="alert"]')?.textContent ?? "",
    notices: [...document.querySelectorAll('section[aria-label="Visualization"] [role="status"]')].filter((n) => /stopped early/.test(n.textContent)).length,
  }));
  check("A timeout shows one clear run error (no duplicate notice)", /Time limit exceeded/.test(tle.alert) && tle.notices === 0, JSON.stringify(tle).slice(0, 140));

  await context.close();
  return { results, problems };
}
