// Draws captions. The layout uses word widths alone, as in backend/offcut/media/captions.py.

import type { CaptionStyle } from "../edit/model.ts";
import type { Params } from "../edit/plan.ts";
import { edges } from "./look.ts";

const WIDEST = 0.8;
const TALL_WIDEST = 0.72;
const LINE = 1.22;
const BASELINE = 0.92;
const SPACE = 0.27;
export const SPEAKERS = ["", "#8ce99a", "#74c0fc", "#ffa8d9", "#ffc078"];
const DARK = "#0c0c0e";

type Preset = {
  font: string;
  size: number;
  outline: number;
  box: number;
  capitals: boolean;
  fills: "none" | "active" | "spoken" | "appear";
};
const preset = (
  font: string, size: number, outline: number, box: number, capitals: boolean, fills: Preset["fills"],
): Preset => ({ font, size, outline, box, capitals, fills }); // prettier-ignore

export const PRESETS: Record<CaptionStyle["preset"], Preset> = {
  clean: preset("Poppins-SemiBold", 0.052, 0.07, 0, false, "none"),
  pop: preset("Poppins-Bold", 0.078, 0.12, 0, true, "appear"),
  karaoke: preset("Poppins-Bold", 0.06, 0.1, 0, false, "spoken"),
  boxed: preset("Poppins-SemiBold", 0.05, 0, 0.78, false, "active"),
  comic: preset("Bangers-Regular", 0.085, 0.14, 0, true, "none"),
  minimal: preset("Poppins-SemiBold", 0.036, 0.05, 0, false, "none"),
};

export type Layout = {
  size: number;
  words: { index: number; text: string; x: number; y: number }[];
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export function fontFor(text: string, own: string): string {
  if (/[\u0600-\u06ff\u0750-\u077f\ufb50-\ufeff]/.test(text)) return "NotoSansArabic-Bold";
  if (/[\u0590-\u05ff]/.test(text)) return "NotoSansHebrew-Bold";
  if (/[\u0250-\u1dff]/.test(text)) return "NotoSans-Bold";
  return own;
}

export function shownText(word: Params, style: CaptionStyle): string {
  let text = String(word.text);
  if (word.rude && style.hideRude) text = text.replace(/(?<=[\p{L}\p{N}_])[\p{L}\p{N}_]/gu, "*");
  return style.uppercase || PRESETS[style.preset].capitals ? text.toUpperCase() : text;
}

/** At most two lines of similar length. `measure` gives a width in letter sizes. */
export function layoutCaption(
  texts: string[],
  measure: (text: string) => number,
  width: number,
  height: number,
  size: number,
  place: string,
): Layout {
  const sizes = texts.map(measure);
  let letter = size * Math.min(width, height);
  const length = (a: number, b: number) =>
    sizes.slice(a, b).reduce((sum, v) => sum + v, 0) + SPACE * (b - a - 1);
  const n = texts.length;
  const tallness = height / width;
  const widest = (tallness > 1.5 ? TALL_WIDEST : WIDEST) * width;
  const [highest, lowest] = edges(tallness);
  let breaks = [n];
  if (length(0, n) * letter > widest && n > 1) {
    let half = 1;
    let low = Infinity;
    for (let i = 1; i < n; i++) {
      const longer = Math.max(length(0, i), length(i, n));
      if (longer < low) [half, low] = [i, longer];
    }
    breaks = [half, n];
  }
  const rows = breaks.map((b, i) => [i ? breaks[i - 1]! : 0, b] as const);
  const longest = Math.max(...rows.map(([a, b]) => length(a, b)));
  letter = Math.min(letter, widest / longest);
  const tall = LINE * letter * rows.length;
  const above = place === "bottom" ? 1 : place === "middle" ? 0.5 : 0;
  const edge = place === "bottom" ? lowest : place === "middle" ? 0.5 : highest;
  const top = edge * height - above * tall;
  const backwards = /[\u0590-\u08ff\ufb1d-\ufeff]/.test(texts.join(" "));
  const words: Layout["words"] = [];
  rows.forEach(([a, b], row) => {
    let x = (width - length(a, b) * letter) / 2;
    const order = Array.from({ length: b - a }, (_, i) => a + i);
    for (const i of backwards ? order.reverse() : order) {
      words.push({ index: i, text: texts[i]!, x, y: top + (row * LINE + BASELINE) * letter });
      x += (sizes[i]! + SPACE) * letter;
    }
  });
  const left = (width - longest * letter) / 2;
  return { size: letter, words, left, top, right: width - left, bottom: top + tall };
}

export function activeWord(words: Params[], k: number): number {
  let found = 0;
  words.forEach((w, i) => {
    if (w.start <= k) found = i;
  });
  return found;
}

export function wordColour(
  word: Params, i: number, active: number, base: string, style: CaptionStyle,
): string {
  const { fills } = PRESETS[style.preset];
  const lit =
    word.strong ||
    ((fills === "active" || fills === "appear") && i === active) ||
    (fills === "spoken" && i <= active);
  return lit ? style.accent : base;
} // prettier-ignore

const TITLE: CaptionStyle = {
  preset: "boxed", size: 0.95, colour: "#ffffff", accent: "#ffffff", uppercase: false,
  hideRude: false, burnIn: true,
}; // prettier-ignore

export function drawTitle(g: Canvas, text: string, place: string, width: number, height: number) {
  const words = text.split(/\s+/).filter(Boolean).map((t) => ({ text: t, start: 0, strong: false }));
  drawCaption(g, { words, place, speaker: 0 }, 0, TITLE, width, height);
}

type Canvas = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function drawCaption(
  g: Canvas,
  params: Params,
  k: number,
  style: CaptionStyle,
  width: number,
  height: number,
) {
  const look = PRESETS[style.preset];
  const words = params.words as Params[];
  const active = activeWord(words, k);
  const texts = words.map((w) => shownText(w, style));
  const font = fontFor(texts.join(" "), look.font);
  g.save();
  g.direction = "ltr";
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `200px "${font}"`;
  const plan = layoutCaption(
    texts,
    (t) => g.measureText(t).width / 200,
    width,
    height,
    look.size * style.size,
    params.place,
  );
  g.font = `${plan.size}px "${font}"`;
  if (look.box) {
    const pad = 0.35 * plan.size;
    g.fillStyle = `rgb(12 12 14 / ${look.box})`;
    g.beginPath();
    g.roundRect(
      plan.left - pad,
      plan.top - pad / 2,
      plan.right - plan.left + 2 * pad,
      plan.bottom - plan.top + pad,
      0.3 * plan.size,
    );
    g.fill();
  }
  const base = SPEAKERS[params.speaker] || style.colour;
  const shown = plan.words.filter((w) => look.fills !== "appear" || w.index <= active);
  if (look.outline) {
    g.strokeStyle = DARK;
    g.lineJoin = "round";
    g.lineWidth = 2 * plan.size * look.outline;
    for (const w of shown) g.strokeText(w.text, w.x, w.y);
  }
  for (const w of shown) {
    g.fillStyle = wordColour(words[w.index]!, w.index, active, base, style);
    g.fillText(w.text, w.x, w.y);
  }
  g.restore();
}

const loading = new Map<string, Promise<unknown>>();

/** Loads the fonts a style can need. Resolves once they can be drawn. */
export function loadFonts(style: CaptionStyle, text: string): Promise<unknown> {
  const own = PRESETS[style.preset].font;
  const names = new Set([own]);
  for (const sample of text.match(/[\u0250-\uffff]/g) ?? []) names.add(fontFor(sample, own));
  return Promise.all(
    [...names].map((name) => {
      let found = loading.get(name);
      if (!found) {
        found = new FontFace(name, `url(/api/fonts/${name}.ttf)`)
          .load()
          .then((face) => document.fonts.add(face));
        found.catch(() => loading.delete(name));
        loading.set(name, found);
      }
      return found;
    }),
  );
}
