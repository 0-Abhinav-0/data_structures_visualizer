"use client";

import type { BinaryTreeValue, StructureState } from "@tracelab/types";
import { motion } from "framer-motion";

import { binaryTreeLayout } from "@/lib/layout";
import { formatCell, formatValue } from "@/lib/utils";
import { treeChanges, treePath } from "@/lib/v2";

const COL = 46;
const ROW = 62;
const R = 17;
const PAD = 26;

/**
 * Binary tree, laid out by in-order position (left subtree always left).
 * The hinted variable anchors the whole tree; the running call's pointers
 * (e.g. its own `root`) are tagged, and the path from the root down to them
 * is highlighted. New nodes grow in; changed links and values flash.
 */
export function BinaryTreeView({ state, prevValue, stepKey }: { state: StructureState; prevValue?: BinaryTreeValue; stepKey: number }) {
  const v = state.value as BinaryTreeValue;
  if (!v.nodes.length) {
    return <p className="font-mono text-[12px] text-subtle">empty tree ({state.name} is null)</p>;
  }
  const byId = new Map(v.nodes.map((n) => [n.id, n]));
  const hasParent = new Set(v.nodes.flatMap((n) => [n.left, n.right]).filter(Boolean) as string[]);
  const roots = [v.anchor, ...v.nodes.filter((n) => !hasParent.has(n.id) && n.id !== v.anchor).map((n) => n.id)].filter(
    (x): x is string => Boolean(x) && byId.has(x as string),
  );
  const { pos, width, depth } = binaryTreeLayout(roots, (id) => byId.get(id));
  const ch = treeChanges(prevValue, v);

  // tags + root-to-pointer paths
  const tags = new Map<string, string[]>();
  const add = (id: string | null, t: string) => id && tags.set(id, [...(tags.get(id) ?? []), t]);
  add(v.anchor, state.name);
  const nullTags: string[] = v.anchor ? [] : [state.name];
  const onPath = new Set<string>();
  for (const [name, id] of Object.entries(v.pointers)) {
    if (name === state.name && id === v.anchor) continue;
    const label = name === state.name ? `${name} (${v.frame_fn})` : name;
    if (!id) {
      nullTags.push(label);
      continue;
    }
    add(id, label);
    const path = treePath(v, v.anchor, id);
    for (let i = 1; i < path.length; i++) onPath.add(`${path[i - 1]}>${path[i]}`);
  }

  const px = (id: string) => PAD + pos.get(id)!.x * COL + COL / 2;
  const py = (id: string) => PAD + 14 + pos.get(id)!.y * ROW;
  const W = PAD * 2 + width * COL;
  const H = PAD * 2 + 14 + (depth - 1) * ROW + R;

  return (
    <div className="space-y-2">
      <div className="max-h-[60vh] overflow-auto">
        <svg width={W} height={H} role="img" aria-label={`binary tree ${state.name}, ${v.nodes.length} nodes`}>
          {v.nodes.flatMap((n) =>
            (["left", "right"] as const).map((side) => {
              const c = n[side];
              if (!c || !pos.has(c) || !pos.has(n.id)) return null;
              const hot = onPath.has(`${n.id}>${c}`);
              const changed = ch.linkChanged.has(n.id);
              return (
                <line
                  key={`${n.id}-${side}`}
                  x1={px(n.id)}
                  y1={py(n.id)}
                  x2={px(c)}
                  y2={py(c)}
                  className={hot || changed ? "stroke-accent" : "stroke-border"}
                  strokeWidth={hot ? 2.5 : changed ? 2 : 1.5}
                />
              );
            }),
          )}
          {v.nodes.map((n) => {
            if (!pos.has(n.id)) return null;
            const tagged = tags.get(n.id);
            const changedVal = ch.valueChanged.has(n.id);
            return (
              <motion.g
                key={n.id}
                initial={ch.added.has(n.id) ? { opacity: 0, scale: 0.6 } : false}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.3 }}
              >
                <title>{`${formatValue(n.val, 80)}${changedVal ? ` (was ${formatValue(ch.valueChanged.get(n.id), 40)})` : ""}`}</title>
                <circle cx={px(n.id)} cy={py(n.id)} r={R} className={tagged ? "fill-raised stroke-accent" : "fill-bg stroke-border"} strokeWidth={tagged ? 2 : 1.25} />
                {changedVal && (
                  <motion.circle key={`f-${stepKey}`} cx={px(n.id)} cy={py(n.id)} r={R} className="fill-accent" initial={{ opacity: 0.8 }} animate={{ opacity: 0 }} transition={{ duration: 0.3 }} />
                )}
                <text x={px(n.id)} y={py(n.id) + 4} textAnchor="middle" className="fill-fg font-mono text-[12px]">
                  {formatCell(n.val).slice(0, 5)}
                </text>
                {tagged && (
                  <text x={px(n.id)} y={py(n.id) - R - 5} textAnchor="middle" className="tl-halo fill-accent font-mono text-[10.5px]">
                    {tagged.join(", ")}
                  </text>
                )}
              </motion.g>
            );
          })}
        </svg>
      </div>
      {nullTags.length > 0 && (
        <p className="flex flex-wrap gap-1.5 font-mono text-[11.5px] text-muted">
          {nullTags.map((t) => (
            <span key={t} className="rounded-sm border border-dashed border-border px-1.5">
              {t} → null
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
