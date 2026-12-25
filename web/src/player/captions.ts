// Draws captions. The layout uses word widths alone, as in backend/offcut/media/captions.py.

import type { CaptionStyle } from "../edit/model.ts";
import type { Params } from "../edit/plan.ts";
import { ease, edges } from "./look.ts";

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
  /** Which words are coloured or shown. */
  fills: "none" | "active" | "spoken" | "appear" | "alone";
  /** How a new word arrives. */
  enters: "none" | "rise" | "pop";
  /** Softness of the shadow, in letter sizes. */
  shadow: number;
  /** The shadow is light, in the accent colour. */
  glow: boolean;
};
const preset = (
  font: string, size: number, outline: number, box: number, capitals: boolean, fills: Preset["fills"],
  enters: Preset["enters"] = "none", shadow = 0, glow = false,
): Preset => ({ font, size, outline, box, capitals, fills, enters, shadow, glow }); // prettier-ignore

export const PRESETS: Record<CaptionStyle["preset"], Preset> = {
  clean: preset("Poppins-SemiBold", 0.052, 0.07, 0, false, "none"),
  pop: preset("Poppins-Bold", 0.078, 0.12, 0, true, "appear", "pop"),
  karaoke: preset("Poppins-Bold", 0.06, 0.1, 0, false, "spoken"),
  boxed: preset("Poppins-SemiBold", 0.05, 0, 0.78, false, "active"),
  comic: preset("Bangers-Regular", 0.085, 0.14, 0, true, "none"),
  minimal: preset("Poppins-SemiBold", 0.036, 0.05, 0, false, "none"),
  word: preset("Baloo2-ExtraBold", 0.115, 0.1, 0, false, "alone", "rise", 0.09),
  impact: preset("Anton-Regular", 0.098, 0.08, 0, true, "appear", "pop", 0.12),
  neon: preset("Baloo2-ExtraBold", 0.075, 0.03, 0, false, "none", "none", 0.14, true),
};
const TOGETHER = 10; // letters that may be shown at once where words come alone
const STRONG_ALONE = 1.25; // a stressed word that is alone is larger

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

/** Which words are on screen with this one. Short ones share a moment: "one of", "is so". */
export function shownAlone(words: Params[], active: number): [first: number, end: number] {
  let first = 0;
  for (let i = 1; i <= words.length; i++) {
    if (i < words.length) {
      const text = words.slice(first, i + 1).map((w) => String(w.text)).join(" ");
      const ends = /[,.!?…;:]$/.test(String(words[i - 1]!.text));
      const [one, other] = [words[i]!, words[first]!];
      const apart = one.strong || other.strong || Boolean(one.big) !== Boolean(other.big);
      if (i - first < 3 && [...text].length <= TOGETHER && !ends && !apart) continue;
    }
    if (active < i) return [first, i];
    first = i;
  }
  return [first, words.length];
}

/** How something is drawn that is still arriving. Distances are in letter sizes. */
export type Motion = {
  dx: number;
  dy: number;
  scale: number;
  turn: number;
  blur: number;
  opacity: number;
};
export const STILL: Motion = { dx: 0, dy: 0, scale: 1, turn: 0, blur: 0, opacity: 1 };

/** k frames after a word appears. */
export function arrival(kind: Preset["enters"], k: number, fps: number): Motion {
  const t = (k + 1) / fps / (kind === "rise" ? 0.12 : 0.2);
  if (kind === "none" || t >= 1) return STILL;
  if (kind === "pop")
    return { ...STILL, scale: 0.55 + 0.45 * ease("spring", t), opacity: Math.min(1, 3 * t) };
  const left = 1 - ease("snappy", t);
  return { ...STILL, dy: 0.55 * left, blur: 0.14 * left, opacity: Math.min(1, 0.25 + t) };
}

/** The style of one caption: that of all captions, or its own. */
export const styleOf = (params: Params, style: CaptionStyle): CaptionStyle =>
  params.look ? { ...style, preset: params.look } : style;

export function wordColour(
  word: Params, i: number, active: number, base: string, style: CaptionStyle,
): string {
  const { fills, glow } = PRESETS[style.preset];
  if (glow) return base; // the light around it has the colour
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
  drawCaption(g, { words, place, speaker: 0 }, 0, TITLE, width, height, 30);
}

type Canvas = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draws a sheet that moves around its own middle. */
export function drawMoved(
  g: Canvas, sheet: OffscreenCanvas, x: number, y: number, m: Motion, letter: number,
) {
  const [w, h] = [sheet.width / 2, sheet.height / 2];
  g.save();
  g.globalAlpha *= m.opacity;
  if (m.blur * letter >= 0.3) g.filter = `blur(${m.blur * letter}px)`;
  g.translate(x + w + m.dx * letter, y + h + m.dy * letter);
  g.rotate((m.turn * Math.PI) / 180);
  g.scale(m.scale, m.scale);
  g.drawImage(sheet, -w, -h);
  g.restore();
} // prettier-ignore

function inkSet(g: Canvas) {
  g.direction = "ltr";
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.lineJoin = "round";
}

export function drawCaption(
  g: Canvas,
  params: Params,
  k: number,
  usual: CaptionStyle,
  width: number,
  height: number,
  fps: number,
) {
  const style = styleOf(params, usual);
  const look = PRESETS[style.preset];
  let words = params.words as Params[];
  let active = activeWord(words, k);
  let from = active;
  let size = look.size * style.size;
  if (look.fills === "alone") {
    const [a, b] = shownAlone(words, active);
    [words, active, from] = [words.slice(a, b), active - a, a];
    if (words[0]!.big) return; // an effect shows it
    if (b - a === 1 && words[0]!.strong) size *= STRONG_ALONE;
  }
  const texts = words.map((w) => shownText(w, style));
  const font = fontFor(texts.join(" "), look.font);
  g.save();
  inkSet(g);
  g.font = `200px "${font}"`;
  const measure = (t: string) => g.measureText(t).width / 200;
  const plan = layoutCaption(texts, measure, width, height, size, params.place);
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
  const all = plan.words.filter((w) => look.fills !== "appear" || w.index <= active);
  const paint = (on: Canvas, shown: Layout["words"]) => {
    on.save();
    inkSet(on);
    on.font = `${plan.size}px "${font}"`;
    if (look.shadow) {
      // The canvas blurs what is drawn, so the shadow is drawn first and on its own.
      const colour = look.glow ? style.accent : "#000000";
      on.fillStyle = on.strokeStyle = colour;
      on.lineWidth = 2 * plan.size * (look.glow ? 0.03 : look.outline);
      const under = new OffscreenCanvas(on.canvas.width, on.canvas.height);
      const u = under.getContext("2d")!;
      inkSet(u);
      u.setTransform(on.getTransform());
      u.font = on.font;
      u.fillStyle = u.strokeStyle = colour;
      u.lineWidth = on.lineWidth;
      const down = look.glow ? 0 : 0.06 * plan.size;
      for (const w of shown) {
        u.strokeText(w.text, w.x, w.y + down);
        u.fillText(w.text, w.x, w.y + down);
      }
      on.save();
      on.resetTransform();
      for (const soft of look.glow ? [look.shadow, 0.04] : [look.shadow]) {
        on.filter = `blur(${soft * plan.size}px)`;
        on.drawImage(under, 0, 0);
      }
      on.restore();
    }
    if (look.outline) {
      on.strokeStyle = DARK;
      on.lineWidth = 2 * plan.size * look.outline;
      for (const w of shown) on.strokeText(w.text, w.x, w.y);
    }
    for (const w of shown) {
      on.fillStyle = wordColour(words[w.index]!, w.index, active, base, style);
      on.fillText(w.text, w.x, w.y);
    }
    on.restore();
  };
  const began = from ? (params.words as Params[])[from]!.start : 0;
  const motion = arrival(look.enters, k - began, fps);
  const arriving = motion === STILL ? [] : look.fills === "alone" ? all : all.filter((w) => w.index === active);
  const resting = all.filter((w) => !arriving.includes(w));
  /** Only the part of the picture that these words need. */
  const sheet = (shown: Layout["words"]) => {
    const room = (Math.max(0.35, 3 * look.shadow) + look.outline) * plan.size;
    const left = Math.min(...shown.map((w) => w.x)) - room;
    const right = Math.max(...shown.map((w) => w.x + measure(w.text) * plan.size)) + room;
    const top = Math.min(...shown.map((w) => w.y)) - BASELINE * plan.size - room;
    const bottom = Math.max(...shown.map((w) => w.y)) + (LINE - BASELINE) * plan.size + room;
    const [x, y] = [Math.floor(left), Math.floor(top)];
    const made = new OffscreenCanvas(Math.ceil(right) - x, Math.ceil(bottom) - y);
    const s = made.getContext("2d")!;
    s.translate(-x, -y);
    paint(s, shown);
    return [made, x, y] as const;
  };
  if (resting.length) {
    if (look.shadow) g.drawImage(...sheet(resting));
    else paint(g, resting);
  }
  if (arriving.length) drawMoved(g, ...sheet(arriving), motion, plan.size);
  g.restore();
}

const loading = new Map<string, Promise<unknown>>();

/** Resolves once these fonts can be drawn. */
export function loadFonts(names: Iterable<string>): Promise<unknown> {
  return Promise.all(
    [...new Set(names)].map((name) => {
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
