import type { TraceEvent, TraceStep } from "@tracelab/types";

import { formatValue } from "./utils";

const v = (x: unknown) => formatValue(x, 24);
const idx = (path: number[]) => path.map((p) => `[${p}]`).join("");

export interface StepStory {
  /** Changes caused by the line that just ran (previous step's line). */
  changes: string[];
  /** What the next line is about to read. */
  reads: string[];
}

/**
 * Plain-English summary of a step, so the code and the picture line up:
 * write/push/pop/frame events are the effect of the line that just ran;
 * read/lookup events belong to the line about to run.
 */
export function describeStep(step: TraceStep, prev?: TraceStep): StepStory {
  const changes: string[] = [];
  const reads: string[] = [];
  const fnName = (id: number) =>
    prev?.views.call_stack?.frames.find((f) => f.frame_id === id)?.fn_name ??
    step.views.call_stack?.frames.find((f) => f.frame_id === id)?.fn_name;

  // hinted structures appearing / leaving scope produce no event, but they are a visible change
  for (const [name, st] of Object.entries(step.structures)) {
    const before = prev?.structures[name];
    if (st.in_scope && before && !before.in_scope) {
      changes.push(st.error ? `${name} in scope` : `${name} = ${formatValue(st.value, 40)}`);
    } else if (!st.in_scope && before?.in_scope) {
      changes.push(`${name} out of scope`);
    }
  }

  for (const e of step.events as TraceEvent[]) {
    switch (e.kind) {
      case "structure_write":
        changes.push(e.old === null || e.old === undefined ? `${e.name}${idx(e.path)} = ${v(e.new)}` : `${e.name}${idx(e.path)}: ${v(e.old)} → ${v(e.new)}`);
        break;
      case "var_write":
        changes.push(e.old === null || e.old === undefined ? `${e.name} = ${v(e.new)}` : `${e.name}: ${v(e.old)} → ${v(e.new)}`);
        break;
      case "stack_push":
        changes.push(`push ${v(e.value)} onto ${e.name}`);
        break;
      case "stack_pop":
        changes.push(`pop ${v(e.value)} from ${e.name}`);
        break;
      case "queue_push":
        changes.push(`enqueue ${v(e.value)} into ${e.name}`);
        break;
      case "queue_pop":
        changes.push(`dequeue ${v(e.value)} from ${e.name}`);
        break;
      case "map_insert":
        changes.push(e.value === undefined ? `insert ${v(e.key)} into ${e.name}` : `${e.name}[${v(e.key)}] = ${v(e.value)}`);
        break;
      case "map_erase":
        changes.push(`erase ${v(e.key)} from ${e.name}`);
        break;
      case "frame_push": {
        const args = Object.entries(e.frame.args).map(([k, a]) => `${k}=${formatValue(a, 12)}`).join(", ");
        changes.push(`call ${e.frame.fn_name}(${args})`);
        break;
      }
      case "frame_pop": {
        const name = fnName(e.frame_id) ?? "call";
        changes.push(e.return_value === null || e.return_value === undefined ? `${name} returned` : `${name} returned ${v(e.return_value)}`);
        break;
      }
      case "path_push":
        changes.push(`path push ${v(e.value)}`);
        break;
      case "path_pop":
        changes.push(`path pop ${v(e.value)}`);
        break;
      case "path_replace":
        changes.push(`path[${e.index}]: ${v(e.old)} → ${v(e.new)}`);
        break;
      case "structure_read":
        reads.push(`${e.name}${idx(e.path)}${e.hit ? " (cache hit)" : ""}`);
        break;
      case "map_lookup":
        reads.push(`${v(e.key)} in ${e.name} (${e.found ? "found" : "not found"})`);
        break;
      // return_value duplicates frame_pop; frame_update is visible in the call stack
      default:
        break;
    }
  }
  return { changes, reads: [...new Set(reads)] };
}
