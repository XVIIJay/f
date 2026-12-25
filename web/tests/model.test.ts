import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  changesBetween,
  cutRange,
  frameToSample,
  frameToX,
  layout,
  removedSpans,
  restoreRange,
  slip,
  ticksPerFrame,
  xToFrame,
  type EditOp,
  type Edl,
} from "../src/edit/model.ts";
import { compile } from "../src/edit/plan.ts";
import { spanOfWords, wordRemoved, type Word } from "../src/edit/words.ts";

const T = 100;
const ai = (id: string, a: number, b: number, enabled = true): EditOp => ({
  id, type: "cut", startTick: a * T, endTick: b * T, track: "v1", params: {}, reason: "quiet",
  confidence: 0.9, createdBy: "ai", locked: false, enabled,
}); // prettier-ignore
const spans = (ops: EditOp[]) => removedSpans(ops, T);

test("segments and sample positions match the server's compiler", () => {
  const url = new URL("../../fixtures/compiler-cases.json", import.meta.url);
  const cases = JSON.parse(readFileSync(url, "utf8")) as {
    edl: Edl;
    segments: number[][];
    samples: number[][];
  }[];
  assert.ok(cases.length > 20);
  for (const c of cases) {
    const tpf = ticksPerFrame(c.edl);
    assert.ok(Number.isInteger(tpf));
    const got = compile(c.edl).segments;
    assert.deepEqual(got.map((s) => [s.srcStart, s.srcEnd, s.outStart]), c.segments);
    assert.deepEqual(
      got.map((s) => [frameToSample(s.srcStart, tpf), frameToSample(s.outStart, tpf)]),
      c.samples,
    );
  }
});

test("a cut across existing cuts only adds what was still there", () => {
  const ops = [ai("a", 10, 20), ai("b", 30, 40)];
  const next = cutRange(ops, 5, 45, T);
  assert.deepEqual(spans(next), [[5, 45]]);
  assert.ok(next.some((o) => o.id === "b"));
});

test("restoring an AI cut switches it off and cutting again switches it on", () => {
  const ops = [ai("a", 10, 20)];
  const off = restoreRange(ops, 10, 20, T);
  assert.equal(off[0]!.enabled, false);
  assert.deepEqual(spans(off), []);
  const on = cutRange(off, 10, 20, T);
  assert.equal(on.length, 1);
  assert.equal(on[0]!.enabled, true);
});

test("restoring part of an AI cut records the kept part", () => {
  const next = restoreRange([ai("a", 10, 40)], 20, 30, T);
  assert.deepEqual(spans(next), [[10, 20], [30, 40]]);
  const keep = next.find((o) => o.enabled === false)!;
  assert.deepEqual([keep.startTick, keep.endTick, keep.createdBy], [2000, 3000, "user"]);
  assert.equal(new Set(next.map((o) => o.id)).size, next.length);
  assert.deepEqual(spans(cutRange(next, 20, 30, T)), [[10, 40]]);
});

test("random edits behave like a set of removed frames", () => {
  let seed = 5;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 60; round++) {
    let ops: EditOp[] = [ai("a", 10, 20), ai("b", 50, 80), ai("c", 90, 95)];
    const gone = new Set<number>();
    for (const [a, b] of spans(ops)) for (let f = a; f < b; f++) gone.add(f);
    for (let step = 0; step < 15; step++) {
      const a = rnd(100);
      const b = a + 1 + rnd(30);
      const cutting = rnd(2) === 0;
      const before = ops;
      ops = (cutting ? cutRange : restoreRange)(ops, a, b, T);
      for (let f = a; f < b; f++) cutting ? gone.add(f) : gone.delete(f);
      const got = new Set<number>();
      let sum = 0;
      for (const o of ops.filter((q) => q.enabled !== false)) {
        sum += (o.endTick - o.startTick) / T;
        for (let f = o.startTick / T; f < o.endTick / T; f++) got.add(f);
      }
      assert.deepEqual([...got].sort(), [...gone].sort());
      assert.equal(sum, got.size, "enabled cuts must not overlap");
      assert.equal(new Set(ops.map((o) => o.id)).size, ops.length, "ids must be unique");
      // Applying the change list to the old ops gives the new ones.
      const map = new Map(before.map((o) => [o.id, o]));
      for (const c of changesBetween(before, ops))
        c.action === "put" ? map.set(c.id, c.op) : map.delete(c.id);
      assert.deepEqual(new Set(map.values()), new Set(ops));
    }
  }
});

test("slip keeps the clip's length", () => {
  const ops = [ai("a", 10, 30), ai("b", 60, 90)];
  assert.deepEqual(spans(slip(ops, [30, 60], 5, T)), [[10, 35], [65, 90]]);
  assert.deepEqual(spans(slip(ops, [30, 60], -5, T)), [[10, 25], [55, 90]]);
});

test("layout maps frames to positions and back", () => {
  const at = (...ops: EditOp[]) =>
    compile({
      version: 1,
      sources: [
        { id: "s", frameRate: { num: 7_056_000, den: 1 }, durationFrames: 100, width: 640,
          height: 360, outputAudioTracks: [] },
      ],
      ops,
    }).segments; // prettier-ignore
  const removed = at(ai("a", 10, 20), ai("b", 50, 80));
  const hidden = layout(removed, [30, 60], 100, false);
  assert.equal(hidden.length, 60);
  assert.deepEqual(hidden.blocks.map((b) => [b.start, b.end, b.kept]), [
    [0, 10, true], [10, 20, false], [20, 30, true], [30, 50, true], [50, 80, false], [80, 100, true],
  ]); // prettier-ignore
  assert.equal(frameToX(hidden.blocks, 85), 45);
  assert.equal(xToFrame(hidden.blocks, 45), 85);
  assert.equal(xToFrame(hidden.blocks, 10), 20);
  const shown = layout(removed, [], 100, true);
  assert.equal(shown.length, 100);
  assert.equal(xToFrame(shown.blocks, 55), 55);

  // Double speed takes half the room, and a held picture adds some.
  const fast = { ...ai("f", 20, 60), type: "speed", params: { startPercent: 200, endPercent: 200 } };
  const held = { ...ai("h", 80, 81), type: "effect", params: { kind: "freeze", seconds: 5e-6 } };
  const odd = layout(at(fast, held), [], 100, false);
  const hold = odd.length - 80;
  assert.ok(hold > 1);
  assert.equal(frameToX(odd.blocks, 40), 30);
  assert.equal(xToFrame(odd.blocks, 30), 40);
  assert.equal(frameToX(odd.blocks, 80), 60);
  assert.equal(xToFrame(odd.blocks, 60 + hold - 1), 80);
  assert.equal(frameToX(odd.blocks, 81), 61 + hold);
});

test("word cuts keep neighbours whole and use the quietest point", () => {
  const w = (start: number, end: number): Word => ({ start, end, text: "x", confidence: 1 });
  const words = [w(0, 1), w(1.02, 1.5), w(2.5, 3)];
  const peaks = new Uint8Array(400).fill(100);
  peaks[104] = 0;
  const [a, b] = spanOfWords(words, 1, 1, 100, 400, peaks);
  assert.equal(a, 104);
  assert.equal(b, 242); // 80 ms before the next word
  assert.deepEqual(spanOfWords(words, 0, 2, 100, 400, peaks), [0, 400]);
  assert.equal(wordRemoved(words[1]!, [[a, b]], 100), true);
  assert.equal(wordRemoved(words[2]!, [[a, b]], 100), false);
});
