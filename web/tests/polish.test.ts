import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { frameToSample, type CaptionStyle, type Edl } from "../src/edit/model.ts";
import { compile, outputFrame } from "../src/edit/plan.ts";
import { bigLayout, bigMotion } from "../src/player/bigtext.ts";
import {
  activeWord, arrival, layoutCaption, shownAlone, wordColour,
} from "../src/player/captions.ts"; // prettier-ignore
import { linePattern, lookAt } from "../src/player/look.ts";
import { addSounds, ducking, Stretch, type Pcm, type SoundFile } from "../src/player/mix.ts";

const url = new URL("../../fixtures/polish-cases.json", import.meta.url);
const cases = JSON.parse(readFileSync(url, "utf8"));

function close(got: unknown, want: unknown, path = "", within = 2e-6) {
  if (typeof want === "number") {
    assert.ok(Math.abs((got as number) - want) <= within, `${path}: ${got} is not ${want}`);
  } else if (want && typeof want === "object") {
    assert.equal(Object.keys(got as object).length, Object.keys(want).length, `${path}: size`);
    for (const [k, v] of Object.entries(want))
      close((got as Record<string, unknown>)[k], v, `${path}.${k}`, within);
  } else assert.equal(got, want, path);
}

/** The same made-up sound as in test_polish_parity.py. */
function pcm(length: number, seed = 7): Pcm {
  const out: Pcm = [new Float32Array(length), new Float32Array(length)];
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (state * 48271) % 2147483647;
    out[0][i] = ((i % 211) / 211 - 0.5) * 0.4 + (state / 2147483647 - 0.5) * 0.02;
    out[1][i] = ((i % 173) / 173 - 0.5) * 0.4;
  }
  return out;
}

test("edits with everything in them compile as on the server", () => {
  assert.ok(cases.edits.length >= 24);
  cases.edits.forEach((c: any, i: number) => {
    const plan = compile(c.edl as Edl);
    const list = plan.segments.map((s) => [
      s.srcStart, s.srcEnd, s.outStart, s.speedIn, s.speedOut, s.hold, s.opening,
    ]); // prettier-ignore
    assert.deepEqual(list, c.segments, `segments ${i}`);
    assert.equal(plan.length, c.length);
    assert.deepEqual(plan.size(1920, 1080), c.size);
    assert.deepEqual(c.outputs.map((_: number, k: number) => outputFrame(plan.segments, k * 9)), c.outputs);
    close(plan.layers.map((x) => [x.opId, x.type, x.start, x.end, x.params]), c.layers, `layers ${i}`);
    for (const [frame, want] of c.looks) {
      const look = lookAt(plan.layers, frame, plan.fps);
      const drawings = look.drawings.map((d) => [d.kind, d.x, d.y, d.size, d.opacity, d.away, d.at]);
      const panes = look.panes.map((p) => [...p.to, ...p.of, p.soft, p.edge]);
      close({ ...look, panes, drawings }, want, `look ${i} at ${frame}`);
    }
    close(plan.sounds.map((s) => [s.opId, s.at, s.gainDb, s.pitchPercent]), c.sounds, "sounds");
    close(
      plan.music.map((m) => [m.opId, m.start, m.end, m.gainDb, m.duckDb, m.pieces, m.drops]),
      c.music,
      "music",
    );
    close(plan.gains, c.gains, "gains");
    close(plan.shifts, c.shifts, "shifts");
    close(ducking(plan, c.speech), c.ducking, "ducking");
  });
});

test("captions break and sit as in the export", () => {
  const measure = (t: string) =>
    [...t].reduce((sum, c) => sum + 0.4 + (c.codePointAt(0)! % 7) * 0.05, 0);
  for (const c of cases.captions) {
    const [w, h, size, place] = c.frame;
    const got = layoutCaption(c.text.split(" "), measure, w, h, size, place);
    close(got.size, c.size, "size");
    close(got.words.map((x) => [x.index, x.x, x.y]), c.words, c.text, 1e-5);
    close([got.left, got.top, got.right, got.bottom], c.box, "box", 1e-5);
  }
  for (const [preset, k, active, shades] of cases.colours) {
    const words = "abcde".split("").map((text, i) => ({ text, start: i * 9, strong: i === 3 }));
    const style = { preset, accent: "#ff0000" } as CaptionStyle;
    assert.equal(activeWord(words, k), active);
    assert.deepEqual(words.map((w, i) => wordColour(w, i, active, "#ffffff", style)), shades);
  }
  for (const [seed, pattern] of cases.lines) assert.deepEqual(linePattern(seed), pattern);
});

test("words arrive, stand and leave as in the export", () => {
  const measure = (t: string) =>
    [...t].reduce((sum, c) => sum + 0.4 + (c.codePointAt(0)! % 7) * 0.05, 0);
  const { alone, words, layouts, big } = cases.arrivals;
  for (const [line, want] of alone)
    assert.deepEqual(line.map((_: unknown, i: number) => shownAlone(line, i)), want);
  for (const [kind, k, want] of words) close(arrival(kind, k, 30), want, `${kind} ${k}`);
  for (const [text, [w, h, size, place], letter, lines, centre, letters] of layouts) {
    const got = bigLayout(text, measure, w, h, size, place);
    assert.equal(got.lines, lines);
    close([got.size, got.centre], [letter, centre], text, 1e-5);
    close(got.letters.map((x) => [x.text, x.x, x.y, x.line]), letters, text, 1e-5);
  }
  for (const [enter, i, k, want] of big)
    close(bigMotion(enter, i, 6, k, 45, 29.97), want, `${enter} ${i} ${k}`);
});

test("sounds and music mix as in the export, whatever the blocks", () => {
  const { edl, speech, level, samples } = cases.mix;
  const plan = compile(edl as Edl);
  const files = new Map<string, SoundFile>(
    edl.assets.map((a: any) => [a.id, { asset: a, pcm: pcm(a.samples) }]),
  );
  const duck = ducking(plan, speech);
  const total = frameToSample(plan.length, plan.tpf);
  const block = 12_000;
  const blocks: Pcm[] = [];
  for (let from = 0; from < total; from += block) {
    const out: Pcm = [new Float32Array(block), new Float32Array(block)];
    addSounds(plan, { speech, level }, duck, files, out, from);
    blocks.push(out);
  }
  const got = samples.map(([i]: number[]) =>
    [i, ...[0, 1].map((ch) => blocks[Math.floor(i! / block)]![ch]![i! % block])]);
  close(got, samples, "mix", 3e-4);
});

test("speeded sound matches the export and can start anywhere", async () => {
  const { edl, count, samples } = cases.stretch;
  const plan = compile(edl as Edl);
  const sound = pcm(400_000);
  const read = async (from: number, n: number): Promise<Pcm> => [
    sound[0].slice(from, from + n),
    sound[1].slice(from, from + n),
  ];
  const stretch = new Stretch(plan.segments[1]!, plan.tpf, read);
  const whole: Pcm = [new Float32Array(count), new Float32Array(count)];
  for (let at = 0; at < count; at += 5000) {
    const part = await stretch.get(at, Math.min(5000, count - at));
    part.forEach((p, ch) => whole[ch]!.set(p, at));
  }
  close(samples.map(([i]: number[]) => [i, whole[0][i!], whole[1][i!]]), samples, "stretch", 3e-4);
  const later = await stretch.get(20_000, 8000);
  const loud = Math.max(...later[0].map(Math.abs));
  assert.ok(loud > 0.15 && loud < 0.35, `level after a jump: ${loud}`);
});
