/** The request the UI sends must carry every option of the loaded example (learn.txt #53). */
import { ViewType } from "@tracelab/types";
import { describe, expect, it } from "vitest";

import { EXAMPLES } from "@/lib/examples.generated";
import { useTraceLab } from "@/lib/store";

const byId = (id: string) => EXAMPLES.find((e) => e.id === id)!;

describe("buildRequest", () => {
  it("keeps the call stack include filter and max depth from the example", () => {
    useTraceLab.getState().loadExample(byId("t13_n_queens"));
    const cs = useTraceLab.getState().buildRequest().views.find((v) => v.type === ViewType.CALL_STACK)!;
    expect(cs.include).toEqual(["main", "solve"]);
    expect(cs.max_depth).toBe(20);
  });

  it("round-trips every example's views and watch list", () => {
    for (const ex of EXAMPLES) {
      useTraceLab.getState().loadExample(ex);
      const req = useTraceLab.getState().buildRequest();
      for (const v of ex.views) {
        const sent = req.views.find((x) => x.type === v.type)!;
        expect(sent, `${ex.id}: ${v.type}`).toBeDefined();
        if (v.include) expect(sent.include).toEqual(v.include);
        if (v.hint_variable) expect(sent.hint_variable).toBe(v.hint_variable);
      }
      expect(req.watch).toEqual(ex.watch);
      expect(req.structures.map((s) => [s.type, s.hint_variable])).toEqual(ex.structures.map((s) => [s.type, s.hint_variable]));
    }
  });

  it("include filter accepts only identifiers and no duplicates", () => {
    const s = useTraceLab.getState();
    s.loadExample(byId("t2_dp"));
    s.addCallStackInclude("f");
    s.addCallStackInclude("f");
    s.addCallStackInclude("not a name");
    expect(useTraceLab.getState().callStackInclude).toEqual(["f"]);
    s.setCallStackMaxDepth(9999);
    expect(useTraceLab.getState().callStackMaxDepth).toBe(200);
  });
});
