// 2.0.0: linked list, binary tree, graph, heap, recursion tree, at the exact steps.
import { apiTrace, ev, example, gotoStep, inPanel, loadExample, openPage, reporter, shootPanel, sleep, stepWhere } from "../lib.mjs";

const valueOf = (t, i, name) => t.steps[i].structures[name].value;

export default async function v2(browser) {
  const { page, context, problems } = await openPage(browser);
  const { check, results } = reporter("v2");

  // ---------- structure menu offers the v2 types ----------
  await page.click('[aria-label="Add structure"]');
  await sleep(250);
  const opts = await page.evaluate(() => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent.trim()));
  await page.keyboard.press("Escape");
  check(
    "The structure menu offers the 5 v2 types",
    ["Linked list", "Binary tree", "Graph", "Heap / priority queue", "Recursion tree"].every((l) => opts.some((o) => o.startsWith(l))),
    JSON.stringify(opts),
  );

  // ---------- linked list reversal ----------
  {
    const ex = example("t14_reverse_list");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    const mid = stepWhere(t, (s) => {
      const v = s.structures.head.value;
      return s.structures.head.in_scope && v.frame_fn === "reverseList" && v.pointers.prev && v.pointers.curr;
    });
    await gotoStep(page, mid);
    const r = await inPanel(page, "head", (sec) => ({
      chains: sec.querySelectorAll('[aria-label^="chain"]').length,
      tags: [...sec.querySelectorAll("span.bg-accent-soft")].map((x) => x.textContent),
      nodes: sec.querySelectorAll('[aria-label^="chain"] div[title]').length,
    }));
    check("Mid-reversal: detached pieces show as separate chains, all 4 nodes visible", r.chains >= 2 && r.nodes === 4, JSON.stringify(r));
    check("Pointer tags prev / curr sit on their nodes", r.tags.includes("prev") && r.tags.includes("curr"), JSON.stringify(r.tags));
    await shootPanel(page, "head", "v2-list-mid");

    const flip = stepWhere(t, (s, i) => {
      if (i === 0 || !s.structures.head.in_scope || !t.steps[i - 1].structures.head.in_scope) return false;
      const a = valueOf(t, i - 1, "head").nodes;
      const b = s.structures.head.value.nodes;
      return s.structures.head.value.frame_fn === "reverseList" && b.some((n) => a.find((m) => m.id === n.id && m.next !== n.next));
    });
    await gotoStep(page, flip);
    check("A flipped next pointer lights up", (await inPanel(page, "head", (sec) => sec.querySelectorAll("span.font-bold.text-accent").length)) >= 1);

    await gotoStep(page, t.steps.length - 1);
    const fin = await inPanel(page, "head", (sec) => ({
      vals: [...sec.querySelectorAll('[aria-label="chain 1"] div[title] > span.relative.px-2\\.5')].map((x) => x.textContent),
      tail: sec.textContent.includes("null"),
    }));
    check("After reversing: one chain 4 → 3 → 2 → 1 → null", JSON.stringify(fin.vals) === JSON.stringify(["4", "3", "2", "1"]) && fin.tail, JSON.stringify(fin));
  }

  // ---------- binary search tree ----------
  {
    const ex = example("t15_bst");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    const inner = stepWhere(t, (s) => {
      const st = s.structures.root;
      return st.in_scope && st.value.frame_fn === "insert" && st.value.pointers.root && st.value.pointers.root !== st.value.anchor && st.value.nodes.length >= 4;
    });
    await gotoStep(page, inner);
    const want = valueOf(t, inner, "root").nodes.length;
    const r = await inPanel(page, "root", (sec) => ({
      circles: sec.querySelectorAll("svg > g > circle").length,
      tags: [...sec.querySelectorAll("svg text.fill-accent")].map((x) => x.textContent),
      pathEdges: sec.querySelectorAll("svg line.stroke-accent").length,
    }));
    check("Inside insert(): the whole tree is drawn", r.circles === want, `${r.circles} vs ${want}`);
    check("The call's own `root` is tagged and the path to it highlighted", r.tags.some((x) => x.includes("root (insert)")) && r.pathEdges >= 1, JSON.stringify(r));
    await shootPanel(page, "root", "v2-bst");
    await gotoStep(page, t.steps.length - 1);
    const done = await inPanel(page, "root", (sec) => sec.querySelectorAll("svg > g > circle").length);
    check("The final BST has all 5 nodes", done === 5, String(done));
  }

  // ---------- graph BFS ----------
  {
    const ex = example("t16_graph_bfs");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    const explore = stepWhere(t, (s) => ev(s, "structure_read", "adj").length > 0 && s.locals.dist !== undefined);
    await gotoStep(page, explore);
    const diag = async () => {
      const ui = await page.evaluate(() => ({ total: Number(document.querySelector("footer").dataset.total), step: Number(document.querySelector("footer").dataset.step), line: document.querySelector("footer").dataset.line }));
      const text = await inPanel(page, "adj", (sec) => sec.textContent.slice(0, 160));
      return `ui ${JSON.stringify(ui)} api total ${t.steps.length} line ${t.steps[explore].line} | ${JSON.stringify(text)}`;
    };
    const exploring = await inPanel(page, "adj", (sec) => sec.textContent.includes("exploring"));
    check("The node whose neighbours are read is marked 'exploring'", exploring === true, exploring ? "" : await diag());
    const grow = stepWhere(t, (s, i) => i > 0 && s.structures.adj.in_scope && t.steps[i - 1].structures.adj.in_scope && s.structures.adj.value.edges.length > valueOf(t, i - 1, "adj").edges.length);
    await gotoStep(page, grow);
    const drawn = await inPanel(page, "adj", (sec) => sec.querySelectorAll("line.tl-draw").length);
    check("A newly added edge draws in", drawn >= 1, drawn >= 1 ? "" : `step ${grow} ` + (await diag()));
    await gotoStep(page, t.steps.length - 1);
    const fin = await inPanel(page, "adj", (sec) => ({
      nodes: sec.querySelectorAll("svg circle").length,
      edges: sec.querySelectorAll("svg line").length,
      d: [...sec.querySelectorAll("svg text.fill-accent")].filter((x) => x.textContent.startsWith("d=")).map((x) => x.textContent),
      note: sec.textContent,
    }));
    check("Final graph: 6 nodes, 7 undirected edges, no arrowheads", fin.nodes === 6 && fin.edges === 7 && /undirected/.test(fin.note), `${fin.nodes} nodes, ${fin.edges} edges`);
    check("Distance overlay labels every node from dist", JSON.stringify(fin.d) === JSON.stringify(["d=0", "d=1", "d=1", "d=2", "d=3", "d=2"]), JSON.stringify(fin.d));
    await shootPanel(page, "adj", "v2-graph");
  }

  // ---------- heap ----------
  {
    const ex = example("t17_heap_kth");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    const pop = stepWhere(t, (s, i) => i > 0 && s.structures.pq.in_scope && t.steps[i - 1].structures.pq.in_scope && s.structures.pq.value.items.length < valueOf(t, i - 1, "pq").items.length);
    await gotoStep(page, pop);
    const oldTop = valueOf(t, pop - 1, "pq").items[0];
    const r = await inPanel(page, "pq", (sec) => ({
      // read the chip itself: the panel's textContent runs into the SVG tooltips
      popped: [...sec.querySelectorAll("span")].find((x) => x.textContent.startsWith("popped "))?.textContent.slice(7),
      order: sec.textContent.includes("min-heap"),
      top: sec.textContent.includes("top"),
    }));
    check("A pop shows the value that left (the old top)", r.popped === String(oldTop) && r.order && r.top, JSON.stringify(r));
    await shootPanel(page, "pq", "v2-heap");
  }

  // ---------- recursion tree ----------
  {
    const ex = example("t18_fib_tree");
    const t = await apiTrace(ex);
    await loadExample(page, ex);
    const mid = stepWhere(t, (s) => s.structures.fib.value.nodes.some((n) => n.state === "running") && s.structures.fib.value.nodes.length >= 4);
    await gotoStep(page, mid);
    const r = await inPanel(page, "fib", (sec) => ({
      running: sec.querySelectorAll("rect.fill-accent-soft").length,
      waiting: sec.querySelectorAll('rect[stroke-dasharray]').length,
    }));
    const wantWaiting = valueOf(t, mid, "fib").nodes.filter((n) => n.state === "waiting").length;
    check("One running call (filled); waiting calls are dashed", r.running === 1 && r.waiting === wantWaiting, `${JSON.stringify(r)} want waiting ${wantWaiting}`);
    await gotoStep(page, t.steps.length - 1);
    const fin = await inPanel(page, "fib", (sec) => ({
      boxes: sec.querySelectorAll("svg > g > rect:first-of-type").length,
      root: [...sec.querySelectorAll("svg text")].map((x) => x.textContent),
    }));
    check("fib(4): 9 calls, root shows = 3", fin.boxes === 9 && fin.root.includes("fib(4)") && fin.root.includes("= 3"), JSON.stringify(fin).slice(0, 160));
    await shootPanel(page, "fib", "v2-recursion");
  }

  await context.close();
  return { results, problems };
}
