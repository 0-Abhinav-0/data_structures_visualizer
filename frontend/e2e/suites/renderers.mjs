// Phase 3: every structure renderer, at the exact steps where an effect must show.
import { apiTrace, ev, example, gotoStep, inPanel, loadExample, openPage, reporter, shootPanel, stepWhere } from "../lib.mjs";

export default async function renderers(browser) {
  const { page, context, problems } = await openPage(browser);
  const { check, results } = reporter("renderers");

  // ---------- DP2D memo ----------
  {
    const ex = example("t2_dp");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    const w = stepWhere(t, (s) => ev(s, "structure_write", "dp").some((e) => e.path[0] > 0));
    await gotoStep(page, w);
    const r = await inPanel(page, "dp", (sec) => ({ arrows: sec.querySelectorAll("path.tl-draw").length, dash: [...sec.querySelectorAll("div")].filter((d) => d.textContent === "—").length }));
    check("DP2D memo: a write draws arrows from dp[day-1][t ≠ last]", r.arrows === 2, JSON.stringify(r));
    check("DP2D: uncomputed cells show —", r.dash > 0);
    await shootPanel(page, "dp", "renderers-dp2d-memo");
    const h = stepWhere(t, (s) => ev(s, "structure_read", "dp").some((x) => x.hit));
    await gotoStep(page, h);
    check("DP2D memo: a cache hit pulses green with HIT", (await inPanel(page, "dp", (sec) => sec.textContent.includes("HIT"))) === true);
  }

  // ---------- DP2D tabulation ----------
  {
    const ex = example("t11_unique_paths");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    await gotoStep(page, stepWhere(t, (s) => ev(s, "structure_write", "dp").some((e) => e.path[0] > 0 && e.path[1] > 0)));
    const r = await inPanel(page, "dp", (sec) => ({ arrows: sec.querySelectorAll("path.tl-draw").length, hit: sec.textContent.includes("HIT") }));
    check("DP2D tab: dp[i][j] gets 2 arrows (up + left) and no HIT labels", r.arrows === 2 && !r.hit, JSON.stringify(r));
  }

  // ---------- DP1D ----------
  {
    const ex = example("t10_climb_stairs");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    await gotoStep(page, stepWhere(t, (s) => ev(s, "structure_write", "dp").some((e) => e.path[0] >= 2)));
    const r = await inPanel(page, "dp", (sec) => ({
      arcs: sec.querySelectorAll("path.tl-draw").length,
      base: [...sec.querySelectorAll("span")].filter((x) => x.textContent === "base" && !x.className.includes("text-transparent")).length,
    }));
    check("DP1D: a write draws 2 arcs (i-1, i-2)", r.arcs === 2, JSON.stringify(r));
    check("DP1D: dp[0] and dp[1] carry the base tag", r.base === 2, JSON.stringify(r));
    await shootPanel(page, "dp", "renderers-dp1d");
  }

  // ---------- Stack ----------
  {
    const ex = example("t3_stack");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    await gotoStep(page, stepWhere(t, (s) => JSON.stringify(s.structures.st.value) === "[1,2]"));
    const r = await inPanel(page, "st", (sec) => sec.textContent);
    check("Stack: [1,2] shows two cards with a top marker", /top/.test(r) && /2.*1/.test(r), r.slice(0, 60));
    await gotoStep(page, stepWhere(t, (s) => ev(s, "stack_pop", "st").length > 0));
    const p = await inPanel(page, "st", (sec) => [...sec.querySelectorAll("div")].some((d) => d.className.includes("border-danger") && d.textContent === "2"));
    check("Stack: a pop leaves a red ghost of the popped value", p === true);
  }

  // ---------- Queue + Array2D overlays ----------
  {
    const ex = example("t8_bfs_grid");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    await gotoStep(page, stepWhere(t, (s) => Array.isArray(s.structures.q.value) && s.structures.q.value.length >= 2));
    const q = await inPanel(page, "q", (sec) => ({ front: sec.textContent.includes("front"), back: sec.textContent.includes("back") }));
    check("Queue: front and back markers", q.front && q.back, JSON.stringify(q));
    await gotoStep(page, stepWhere(t, (s, i) => i > 3 && ev(s, "queue_pop", "q").length > 0));
    check("Queue: a pop leaves a red ghost", (await inPanel(page, "q", (sec) => [...sec.querySelectorAll("div")].some((d) => d.className.includes("border-danger")))) === true);
    await gotoStep(page, stepWhere(t, (s) => JSON.stringify(s.structures.vis.value ?? []).split("true").length > 5));
    const g = await inPanel(page, "grid", (sec) => ({ corners: sec.querySelectorAll("span.text-accent.absolute").length, note: sec.textContent.includes("corner = distance (dist)") }));
    check("Array2D distance overlay: corner numbers from dist", g.corners > 0 && g.note, JSON.stringify(g));
    const v = await inPanel(page, "vis", (sec) => ({ dim: sec.querySelectorAll("div.opacity-40").length, note: sec.textContent.includes("dimmed = visited") }));
    check("Array2D visited overlay: visited cells are dimmed", v.dim > 0 && v.note, JSON.stringify(v));
    await shootPanel(page, "grid", "renderers-array2d");
  }

  // ---------- String + HashSet ----------
  {
    const ex = example("t9_longest_substring");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    await gotoStep(page, stepWhere(t, (s) => ev(s, "map_erase", "seen").length > 0));
    const s = await inPanel(page, "s", (sec) => ({ cells: sec.querySelectorAll("div[title^='s[']").length, quotes: sec.textContent.includes('"') }));
    check("String: 6 character cells with the quote bracket", s.cells === 6 && s.quotes, JSON.stringify(s));
    const set = await inPanel(page, "seen", (sec) => ({ ghost: Boolean(sec.querySelector(".line-through")), keyOnly: sec.textContent.includes("key") && !sec.textContent.includes("value") }));
    check("HashSet: an erase shows a struck-through red row; no value column", set.ghost && set.keyOnly, JSON.stringify(set));
    await gotoStep(page, stepWhere(t, (st) => ev(st, "map_lookup", "seen").some((e) => !e.found)));
    check("HashSet: a failed lookup shows a 'not found' chip", (await inPanel(page, "seen", (sec) => sec.textContent.includes("not found"))) === true);
  }

  // ---------- Ordered map ----------
  {
    const ex = example("t12_char_freq");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    const er = stepWhere(t, (s) => ev(s, "map_erase", "freq").length > 0);
    await gotoStep(page, er - 1);
    const keys = await inPanel(page, "freq", (sec) => [...sec.querySelectorAll("div[title*='freq[']")].map((d) => d.title.match(/freq\[(.+?)\]/)[1]));
    check("Ordered map: rows in sorted key order", keys.length >= 2 && JSON.stringify(keys) === JSON.stringify([...keys].sort()), JSON.stringify(keys));
    check("Ordered map: the header shows the sorted tag", (await inPanel(page, "freq", (sec) => sec.querySelector("header").textContent.includes("sorted"))) === true);
    await gotoStep(page, er);
    check("Map: an erase fades out red", (await inPanel(page, "freq", (sec) => Boolean(sec.querySelector(".line-through")))) === true);
    await gotoStep(page, stepWhere(t, (s) => ev(s, "map_insert", "freq").some((e) => e.value === 2)));
    check("Map: a value update flashes and shows the old value", (await inPanel(page, "freq", (sec) => sec.textContent.includes("was 1"))) === true);
    await shootPanel(page, "freq", "renderers-map");
  }

  // ---------- Unordered map lookup ----------
  {
    const ex = example("t5_twosum");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    await gotoStep(page, stepWhere(t, (s) => ev(s, "map_lookup", "seen").some((e) => e.found)));
    check("HashMap: a found lookup outlines the row", (await inPanel(page, "seen", (sec) => [...sec.querySelectorAll("div")].some((d) => d.className.includes("outline-accent")))) === true);
  }

  await context.close();
  return { results, problems };
}
