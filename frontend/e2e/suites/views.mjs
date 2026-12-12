// Phase 4: call stack + backtracking path views, at the exact steps.
import { apiTrace, decoLines, ev, example, gotoStep, inPanel, loadExample, openPage, panelHandle, reporter, shootPanel, sleep, stepWhere, tagTexts } from "../lib.mjs";

export default async function views(browser) {
  const { page, context, problems } = await openPage(browser);
  const { check, results } = reporter("views");

  // ---------- call stack with return values (memo DP) ----------
  {
    const ex = example("t2_dp");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    let ok = true;
    for (const i of [5, 40, 90, 150]) {
      await gotoStep(page, i);
      const want = t.steps[i].views.call_stack.frames.length;
      const r = await inPanel(page, "Call stack", (sec) => {
        const cs = [...sec.querySelectorAll("ol > li > button")];
        return { n: cs.length, running: cs.filter((b) => b.textContent.includes("running")).length, last: cs.at(-1)?.textContent.includes("running") };
      });
      if (r.n !== want || r.running !== 1 || !r.last) ok = false;
    }
    check("One card per frame; exactly one 'running' card, at the bottom", ok);

    const push = stepWhere(t, (s, i) => i > 0 && ev(s, "frame_push").length > 0 && s.views.call_stack.frames.length >= 3);
    await gotoStep(page, push);
    const fn = ev(t.steps[push], "frame_push")[0].frame.fn_name;
    const top = await inPanel(page, "Call stack", (sec) => [...sec.querySelectorAll("ol > li > button")].at(-1).textContent);
    check("A pushed call becomes the running card", top.startsWith(fn) && top.includes("running"), top.slice(0, 60));

    const pop = stepWhere(t, (s) => ev(s, "frame_pop").some((e) => e.return_value === 70));
    await gotoStep(page, pop);
    const r = await inPanel(page, "Call stack", (sec) => ({
      chip: [...sec.querySelectorAll("ol > li > button")].at(-1).textContent,
      ghost: [...sec.querySelectorAll("ol > li")].some((li) => li.className.includes("border-dashed") && li.textContent.includes("returned 70")),
    }));
    check("A return shows 'f returned 70' on the caller's card", r.chip.includes("f returned 70"), r.chip.slice(-40));
    check("The finished call slides out as a dashed ghost", r.ghost);
    check("The value lands on the caller's line in the editor", ((await tagTexts(page, "tl-tag-ret")) ?? []).some((x) => x.includes("got 70 from f")));
    await shootPanel(page, "Call stack", "views-return");

    const deep = stepWhere(t, (s) => s.views.call_stack.frames.length >= 5);
    await gotoStep(page, deep);
    const frames = t.steps[deep].views.call_stack.frames;
    const want = [...new Set(frames.slice(0, -1).map((f) => f.line))].filter((l) => l !== t.steps[deep].line && l !== t.steps[deep - 1].line).sort();
    const got = (await decoLines(page, "tl-line-caller")).sort();
    check("Every waiting caller's line is marked in the editor", JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(got)} vs ${JSON.stringify(want)}`);

    const first = (await panelHandle(page, "Call stack")).asElement();
    const card = await first.evaluateHandle((sec) => sec.querySelectorAll("ol > li > button")[0]);
    await card.asElement().hover();
    await sleep(250);
    check("Hovering a card highlights its line", JSON.stringify(await decoLines(page, "tl-line-hover")) === JSON.stringify([frames[0].line]));
    await card.asElement().click();
    await sleep(400);
    const visible = await page.evaluate((line) => window.monaco.editor.getEditors()[0].getVisibleRanges().some((r) => r.startLineNumber <= line && line <= r.endLineNumber), frames[0].line);
    check("Clicking a card scrolls the editor to its line", visible);
    await page.mouse.move(5, 5);
    await sleep(250);
    check("Leaving the card clears the highlight", (await decoLines(page, "tl-line-hover")).length === 0);
  }

  // ---------- path push / pop / scope (subsets) ----------
  {
    const ex = example("t4_subsets");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    await gotoStep(page, 0);
    check("Path out of scope is said, not shown as empty", (await inPanel(page, "Backtracking path", (sec) => sec.textContent.includes("not found in scope at this step"))) === true);

    const push = stepWhere(t, (s) => ev(s, "path_push").length > 0 && s.views.backtrack_path.path.length >= 2);
    await gotoStep(page, push);
    const want = t.steps[push].views.backtrack_path.path;
    const r = await inPanel(page, "Backtracking path", (sec) => ({
      chips: [...sec.querySelectorAll('[aria-label^="path"] > span[title]')].filter((x) => !x.className.includes("danger")).map((x) => x.textContent),
      arrows: [...sec.querySelectorAll('[aria-label^="path"] > span')].filter((x) => x.textContent === "→").length,
      badge: sec.querySelector("header").textContent,
    }));
    check("Path chips match the path, with arrows between them, push badge", JSON.stringify(r.chips) === JSON.stringify(want.map(String)) && r.arrows === want.length - 1 && r.badge.includes("push"), JSON.stringify(r));

    const pop = stepWhere(t, (s) => ev(s, "path_pop").length > 0);
    await gotoStep(page, pop);
    const g = await inPanel(page, "Backtracking path", (sec) => [...sec.querySelectorAll('[aria-label^="path"] > span')].filter((x) => x.className.includes("border-danger")).map((x) => x.textContent));
    check("A pop flies the removed chip out in red", JSON.stringify(g) === JSON.stringify([String(ev(t.steps[pop], "path_pop")[0].value)]), JSON.stringify(g));
    await shootPanel(page, "Backtracking path", "views-path-pop");

    await gotoStep(page, stepWhere(t, (s) => ev(s, "frame_update").length > 0));
    check("A waiting caller whose argument changed is flagged", (await inPanel(page, "Call stack", (sec) => [...sec.querySelectorAll("ol > li > button")].slice(0, -1).some((b) => b.querySelector("span.bg-accent-soft")))) === true);
  }

  // ---------- n-queens: replace, include filter, hidden calls ----------
  {
    const ex = example("t13_n_queens");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    const rep = stepWhere(t, (s) => ev(s, "path_replace").some((e) => e.new !== -1));
    await gotoStep(page, rep);
    const e = ev(t.steps[rep], "path_replace").find((x) => x.new !== -1);
    const r = await inPanel(page, "Backtracking path", (sec) => ({ badge: sec.querySelector("header").textContent, titles: [...sec.querySelectorAll('[aria-label^="path"] > span[title]')].map((c) => c.title) }));
    check("A replace swaps the chip in place (old value in its title)", r.badge.includes("replace") && r.titles[e.index]?.includes(`= ${e.new} (was ${e.old})`), r.titles[e.index]);

    await gotoStep(page, stepWhere(t, (s) => ev(s, "frame_pop").some((x) => x.return_value === false)));
    const h = await inPanel(page, "Call stack", (sec) => ({ chip: [...sec.querySelectorAll("ol > li > button")].at(-1)?.textContent ?? "", safe: [...sec.querySelectorAll("ol > li > button")].filter((b) => b.textContent.startsWith("safe(")).length }));
    check("Include filter: no card for safe(), but its return still shows", h.safe === 0 && h.chip.includes("safe returned false"), JSON.stringify(h));

    await gotoStep(page, stepWhere(t, (s) => s.views.call_stack.depth > s.views.call_stack.frames.length));
    const meta = await inPanel(page, "Call stack", (sec) => sec.querySelector("header").textContent);
    check("Hidden frames are counted in the header", /not shown/.test(meta), meta);
    const label = await inPanel(page, "Call stack", (sec) => [...sec.querySelectorAll("ol > li > button")].at(-1).textContent);
    check("A card waiting on a hidden call says 'in hidden call', not 'running'", label.includes("in hidden call") && !label.includes("running"), label.slice(0, 50));
    await shootPanel(page, "Call stack", "views-filtered");
  }

  await context.close();
  return { results, problems };
}
