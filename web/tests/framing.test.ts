import assert from "node:assert/strict";
import test from "node:test";
import { recorded, shiftSubject } from "../src/edit/framing.ts";
import { TICKS, type EditOp } from "../src/edit/model.ts";
import { along } from "../src/edit/plan.ts";
import { panesAt } from "../src/player/look.ts";

const FPS = 30;
const TPF = TICKS / FPS;
const shot = (params: Record<string, unknown>): EditOp => ({
  id: "r", type: "reframe", startTick: 100 * TPF, endTick: 400 * TPF, track: "framing", params,
  reason: "", confidence: 1, createdBy: "ai", locked: false,
}); // prettier-ignore
const at = (op: EditOp, k: number) =>
  along((op.params.path ?? []) as number[][], k, op.params.x as number, op.params.y as number);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 2e-4, `${a} is not ${b}`);

test("a correction holds from here to the end of the shot and glides in", () => {
  const path = [[0, 0.3, 0.5], [120, 0.5, 0.5], [299, 0.6, 0.5]]; // prettier-ignore
  const before = shot({ layout: "crop", x: 0.5, y: 0.5, path });
  const after = shiftSubject(before, 100 + 150, [0.1, 0], [0.3, 1], TPF, FPS);
  for (const k of [0, 60, 120, 138]) near(at(after, k)[0], at(before, k)[0]);
  for (const k of [150, 200, 299]) near(at(after, k)[0], at(before, k)[0] + 0.1);
  const keys = (after.params.path as number[][]).map((p) => p[0]!);
  assert.deepEqual(keys, [...new Set(keys)].sort((a, b) => a - b));
  assert.deepEqual(before.params.path, path);
});

test("near its start the whole shot moves, and never past the edge", () => {
  const still = shiftSubject(shot({ x: 0.5, y: 0.5, path: [] }), 100, [0.9, 0.2], [0.3, 1], TPF, FPS);
  assert.deepEqual([still.params.x, still.params.y, still.params.path], [0.85, 0.5, []]);
  const back = shiftSubject(still, 100, [-0.1, 0], [0.3, 1], TPF, FPS);
  near(back.params.x as number, 0.75);
});

test("a click on a cropped picture finds the point in the recording", () => {
  const panes = panesAt({ shape: 9 / 16, source: 16 / 9, layout: "crop", x: 0.7, y: 0.5, path: [] }, 0);
  const [x, y] = recorded(panes, 0.5, 0.25);
  near(x, 0.7);
  near(y, 0.25);
  assert.deepEqual(recorded([], 0.2, 0.3), [0.2, 0.3]);
});
