// Pictures of another shape: which part of each shot is shown, and correcting it by hand.

import { panesAt, type Pane } from "../player/look.ts";
import type { Aspect, EditOp } from "./model.ts";
import { along, settings, type Plan } from "./plan.ts";

export const SHAPES: [Aspect, string][] = [
  ["source", "As recorded"], ["9:16", "9:16"], ["4:5", "4:5"], ["1:1", "1:1"], ["16:9", "16:9"],
]; // prettier-ignore
export const LAYOUTS: Record<string, string> = {
  crop: "Follow the subject", fill: "Whole picture, blurred edges", stack: "Facecam above",
  split: "Two halves", pip: "Facecam in a corner",
}; // prettier-ignore
export const NEEDS_BOX = ["stack", "split", "pip"];
const BRIDGE = 0.4; // seconds in which the camera reaches a corrected place

/** What is on screen at an output frame. The part that follows the subject comes first. */
export function panes(plan: Plan, out: number): Pane[] {
  const layer = plan.layers.find((l) => l.type === "reframe" && l.start <= out && out < l.end);
  return layer ? panesAt(layer.params, out - layer.start) : [];
}

/** The point of the recording at a point of the finished picture, both as shares. */
export function recorded(found: Pane[], x: number, y: number): [number, number] {
  const inside = found.filter(({ to, soft }) => !soft && x >= to[0] && x <= to[0] + to[2] && y >= to[1] && y <= to[1] + to[3]);
  const pane = inside.at(-1);
  if (!pane) return [x, y];
  const { to, of } = pane;
  return [of[0] + ((x - to[0]) / to[2]) * of[2], of[1] + ((y - to[1]) / to[3]) * of[3]];
}

const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);
const round = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * Move what the camera looks at, from a source frame to the end of the shot. What came before keeps
 * its place, and the camera glides across. `view` is the size of the visible part.
 */
export function shiftSubject(
  op: EditOp, frame: number, by: [number, number], view: [number, number], tpf: number, fps: number,
): EditOp {
  const p = settings(op);
  const k = Math.round(frame - op.startTick / tpf);
  // The camera cannot look past the edge, so a stored place outside would swallow the next drag.
  const inside = (x: number, y: number): [number, number] => [
    clamp(x, view[0] / 2, 1 - view[0] / 2),
    clamp(y, view[1] / 2, 1 - view[1] / 2),
  ];
  const at = (f: number) => inside(...along(p.path, f, p.x, p.y));
  const moved = (f: number): number[] => {
    const [x, y] = at(f);
    const [a, b] = inside(x + by[0], y + by[1]);
    return [f, round(a), round(b)];
  };
  const still = (f: number): number[] => [f, ...at(f).map(round)];
  const path = p.path as number[][];
  const bridge = Math.round(BRIDGE * fps);
  if (k <= bridge) {
    // The whole shot moves.
    if (!path.length) {
      const [, x, y] = moved(0);
      return { ...op, params: { ...op.params, x, y } };
    }
    return { ...op, params: { ...op.params, path: path.map((q) => moved(q[0]!)) } };
  }
  const next = [
    ...(path.length ? path.filter((q) => q[0]! < k - bridge).map((q) => still(q[0]!)) : [still(0)]),
    still(k - bridge),
    moved(k),
    ...path.filter((q) => q[0]! > k).map((q) => moved(q[0]!)),
  ].filter((q, i, all) => i === 0 || q[0]! > all[i - 1]![0]!);
  return { ...op, params: { ...op.params, path: next } };
}
