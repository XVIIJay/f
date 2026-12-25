// The kinds of edit a person sees, and what can be done to them besides cutting.

import type { Edl, EditOp, Levels } from "./model.ts";
import { LAYOUTS } from "./framing.ts";
import { maxZoom, settings, type Params } from "./plan.ts";

export type KindId =
  | "cut" | "speed" | "zoom" | "effect" | "caption" | "sfx" | "music" | "audioMix" | "reframe"; // prettier-ignore
export type Kind = {
  id: KindId;
  name: string;
  one: string;
  types: string[];
  /** Its row in the edit, its slider, and what the planner calls it. */
  track: string;
  level?: keyof Levels;
  mode: string;
};

export const KINDS: Kind[] = [
  { id: "cut", name: "Cuts", one: "cut", types: ["cut"], track: "v1", mode: "cut" },
  { id: "zoom", name: "Zooms", one: "zoom", types: ["zoom"], track: "zoom", level: "zoom", mode: "zooms" },
  { id: "effect", name: "Effects", one: "effect", types: ["effect", "transition"], track: "effects", level: "effects", mode: "effects" },
  { id: "caption", name: "Captions", one: "caption", types: ["caption"], track: "captions", level: "captions", mode: "captions" },
  { id: "sfx", name: "Sounds", one: "sound", types: ["sfx"], track: "sounds", level: "sounds", mode: "sounds" },
  { id: "music", name: "Music", one: "piece of music", types: ["music"], track: "music", level: "music", mode: "music" },
  { id: "speed", name: "Speed", one: "speed change", types: ["speed"], track: "v1", mode: "cut" },
  { id: "audioMix", name: "Volume", one: "volume change", types: ["audioMix"], track: "voice", mode: "sounds" },
  { id: "reframe", name: "Framing", one: "framed shot", types: ["reframe"], track: "framing", mode: "reframe" },
]; // prettier-ignore

export const kindOf = (type: string) => KINDS.find((k) => k.types.includes(type))!;

export const MOVES: Record<string, string> = {
  punch: "Punch in", push: "Slow push", pull: "Pull out", snap: "Snap", follow: "Follow",
  whip: "Whip", hold: "Hold and release", drift: "Slow drift",
}; // prettier-ignore
export const EFFECTS: Record<string, string> = {
  flash: "Flash", shake: "Shake", glow: "Glow", rgbSplit: "Colour split", blur: "Blur",
  vignette: "Dark edges", speedLines: "Speed lines", colourPop: "Strong colours", grain: "Film grain",
}; // prettier-ignore
export const OTHER_EFFECTS: Record<string, string> = {
  freeze: "Freeze", reveal: "Reveal", arrow: "Arrow", circle: "Circle", pip: "Inset",
  overlay: "Picture", title: "Title", bigText: "Big words", spotlight: "Spotlight",
};
export const DESIGNS: Record<string, string> = {
  sticker: "Sticker", frost: "Frost", candy: "Candy", gold: "Gold", alert: "Alert", neon: "Neon",
}; // prettier-ignore
export const TRANSITIONS: Record<string, string> = {
  dipBlack: "Dip to black", dipWhite: "Dip to white", whip: "Whip across",
}; // prettier-ignore

const signed = (db: number) => `${db > 0 ? "+" : db < 0 ? "−" : ""}${Math.abs(Math.round(db))} dB`;

/** A few words that say what an op does. */
export function describe(op: EditOp, edl: Edl): string {
  const p = settings(op);
  const asset = () => edl.assets?.find((a) => a.id === p.assetId)?.name ?? "New file";
  switch (op.type) {
    case "zoom":
      return `${MOVES[p.move]}, ${p.scale.toFixed(2)}×`;
    case "effect":
      if (p.kind === "title" || p.kind === "bigText") return p.text;
      return p.kind === "overlay" ? asset() : (EFFECTS[p.kind] ?? OTHER_EFFECTS[p.kind] ?? p.kind);
    case "transition":
      return TRANSITIONS[p.kind]!;
    case "caption":
      return p.words.map((w: Params) => w.text).join(" ");
    case "sfx":
    case "music":
      return asset();
    case "reframe":
      return LAYOUTS[p.layout]!;
    case "speed":
      return p.startPercent === p.endPercent
        ? `${p.startPercent}% speed`
        : `${p.startPercent}% to ${p.endPercent}% speed`;
    case "audioMix":
      return signed(p.gainDb);
    default:
      return op.reason;
  }
}

/** Only one of these can happen at a time. */
const ALONE = new Set(["speed", "zoom", "caption", "music", "reframe"]);

/** Free source frames around a position, between others of the same type. */
export function roomFor(edl: Edl, type: string, frame: number, tpf: number, except = ""): [number, number] | null {
  let [low, high] = [0, edl.sources[0]!.durationFrames];
  if (!ALONE.has(type)) return [low, high];
  for (const o of edl.ops) {
    if (o.type !== type || o.enabled === false || o.id === except) continue;
    const [a, b] = [o.startTick / tpf, o.endTick / tpf];
    if (a <= frame && frame < b) return null;
    if (b <= frame) low = Math.max(low, b);
    else high = Math.min(high, a);
  }
  return [low, high];
}

export function newOp(edl: Edl, type: string, a: number, b: number, tpf: number, params: Params): EditOp {
  const ids = new Set(edl.ops.map((o) => o.id));
  let id = `user-${type}-${a}`;
  while (ids.has(id)) id += "a";
  return {
    id, type, startTick: a * tpf, endTick: b * tpf, track: kindOf(type).track, params,
    reason: "You added this", confidence: 1, createdBy: "user", locked: true, enabled: true,
  }; // prettier-ignore
}

/** Move an op by whole source frames, with everything in it that has its own position. */
export function moved(op: EditOp, by: number, tpf: number): EditOp {
  const params = { ...op.params } as Params;
  if (params.drops) params.drops = params.drops.map((d: number) => d + by * tpf);
  return { ...op, startTick: op.startTick + by * tpf, endTick: op.endTick + by * tpf, params };
}

/** New text for a caption. Words that stay keep their time; otherwise time is shared by length. */
export function retext(words: Params[], text: string): Params[] {
  const next = text.split(/\s+/).filter(Boolean).slice(0, 40);
  if (!next.length) return words;
  if (next.length === words.length) return words.map((w, i) => ({ ...w, text: next[i]! }));
  const start = words[0]!.startMs as number;
  const end = words[words.length - 1]!.endMs as number;
  const letters = next.reduce((n, w) => n + w.length + 1, 0);
  const strong = new Set(words.filter((w) => w.strong).map((w) => w.text));
  let at = 0;
  return next.map((w) => {
    const from = start + Math.floor(((end - start) * at) / letters);
    at += w.length + 1;
    const to = start + Math.floor(((end - start) * at) / letters);
    return { text: w, startMs: from, endMs: to, strong: strong.delete(w), rude: false };
  });
}

export const zoomLimit = (edl: Edl) => maxZoom(edl.sources[0]!.height);
