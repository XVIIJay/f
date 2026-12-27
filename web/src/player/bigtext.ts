// A few large decorated words, as in backend/offcut/media/bigtext.py.
// fixtures/polish-cases.json tests the layout and the movement of both.

import { drawMoved, fontFor, STILL, type Motion } from "./captions.ts";
import { ease, edges, type Drawing } from "./look.ts";

const WIDEST = 0.86; // shares of the frame
const TALLEST = 0.44;
const LARGEST = 0.32; // letter size, share of the shorter side
const LINE = 0.98;
const CAPS = 0.86;
const MOST_LINES = 3;
const CAPTIONS = 0.18; // height kept free for captions
const LEAVES = 0.16; // seconds

type Design = {
  font: string;
  /** Colour at the top and the bottom, for every line in turn. */
  fills: [string, string][];
  edge: string;
  outline: number;
  depth: number;
  glow: string;
  shine: number;
  capitals: boolean;
};
export const DESIGNS: Record<string, Design> = {
  sticker: {
    font: "LuckiestGuy-Regular", fills: [["#fffcd6", "#ffe25e"], ["#dcffe2", "#6fe58d"]],
    edge: "#122218", outline: 0.11, depth: 0.06, glow: "#000000", shine: 0.7, capitals: true,
  },
  frost: {
    font: "TitanOne-Regular", fills: [["#f4feff", "#63cbe2"]],
    edge: "#124a5a", outline: 0.045, depth: 0.09, glow: "#7ff0ff", shine: 0.8, capitals: true,
  },
  candy: {
    font: "Baloo2-ExtraBold", fills: [["#ffeafc", "#ff86e2"]],
    edge: "#7c2370", outline: 0.05, depth: 0.07, glow: "#ff9cf0", shine: 0.6, capitals: false,
  },
  gold: {
    font: "Anton-Regular", fills: [["#fff8d0", "#f2a91f"]],
    edge: "#4d2c05", outline: 0.045, depth: 0.07, glow: "#ffc24a", shine: 0.6, capitals: true,
  },
  alert: {
    font: "LuckiestGuy-Regular", fills: [["#ff9a8c", "#e2170f"], ["#ffffff", "#ffd9d5"]],
    edge: "#2b0503", outline: 0.1, depth: 0.06, glow: "#ff3b2f", shine: 0.6, capitals: true,
  },
  neon: {
    font: "Baloo2-ExtraBold", fills: [["#ffffff", "#e2fbff"]],
    edge: "#0b7fd0", outline: 0.02, depth: 0, glow: "#28d7ff", shine: 1, capitals: false,
  },
}; // prettier-ignore

export type Letter = { text: string; x: number; y: number; line: number };
export type BigLayout = {
  size: number;
  letters: Letter[];
  lines: number;
  centre: [x: number, y: number];
};

/** The words as this design writes them. */
export function shownBig(text: string, design: string): string {
  const plain = text.split(/\s+/).filter(Boolean).join(" ");
  return DESIGNS[design]!.capitals ? plain.toUpperCase() : plain;
}

export function designFont(text: string, design: string): string {
  const own = /[\u0100-\u024f]/.test(text) ? "Baloo2-ExtraBold" : DESIGNS[design]!.font;
  return fontFor(text, own);
}

/** Every way to divide n words into `count` lines, in order. */
function divisions(n: number, count: number, from = 0): number[][] {
  if (count === 1) return [[n]];
  const found: number[][] = [];
  for (let cut = from + 1; cut < n; cut++)
    for (const rest of divisions(n, count - 1, cut)) found.push([cut, ...rest]);
  return found;
}

/** The arrangement in one to three lines that allows the largest letters. */
export function bigLayout(
  text: string,
  measure: (text: string) => number,
  width: number,
  height: number,
  size: number,
  place: string,
): BigLayout {
  const words = text.split(/\s+/).filter(Boolean);
  const found: [letter: number, rows: string[]][] = [];
  for (let count = 1; count <= Math.min(MOST_LINES, words.length); count++) {
    let longest = Infinity;
    let best: string[] = [];
    for (const ends of divisions(words.length, count)) {
      const rows = ends.map((end, i) => words.slice(i ? ends[i - 1] : 0, end).join(" "));
      const wide = Math.max(...rows.map(measure));
      if (wide < longest) [longest, best] = [wide, rows];
    }
    const fits = Math.min((WIDEST * width) / longest, (TALLEST * height) / (LINE * count));
    found.push([Math.min(LARGEST * Math.min(width, height), fits), best]);
  }
  const largest = Math.max(...found.map(([letter]) => letter));
  const [full, rows] = found.find(([letter]) => letter >= 0.97 * largest)!;
  const letter = full * size;
  const tall = LINE * letter * rows.length;
  const [highest, lowest] = edges(height / width);
  const top =
    place === "top"
      ? highest * height
      : place === "middle"
        ? 0.44 * height - tall / 2
        : (lowest - CAPTIONS) * height - tall;
  // Joined and right-to-left scripts change shape when they are taken apart.
  const whole = /[^\u0020-\u052f\u1e00-\u206f\u20a0-\u20bf]/.test(text);
  const letters: Letter[] = [];
  rows.forEach((row, line) => {
    const left = (width - measure(row) * letter) / 2;
    const y = top + (line * LINE + CAPS) * letter;
    const parts = whole ? [row] : [...row];
    parts.forEach((part, i) => {
      if (part !== " ")
        letters.push({ text: part, x: left + measure(parts.slice(0, i).join("")) * letter, y, line });
    });
  });
  return { size: letter, letters, lines: rows.length, centre: [width / 2, top + tall / 2] };
}

/** What moves on its own. */
function pieces(plan: BigLayout, enter: string): Letter[][] {
  if (enter === "letters") return plan.letters.map((x) => [x]);
  if (enter === "drop")
    return Array.from({ length: plan.lines }, (_, n) => plan.letters.filter((x) => x.line === n));
  return [plan.letters];
}

/** Movement of piece i of `count`, k frames after the words appear. Still in between. */
export function bigMotion(
  enter: string, i: number, count: number, k: number, length: number, fps: number,
): Motion {
  let t = (k + 1) / fps;
  const m = { ...STILL };
  if (enter === "letters") {
    t = (t - i * Math.min(0.03, 0.45 / count)) / 0.26;
    if (t <= 0) return { ...STILL, opacity: 0 };
    if (t < 1) {
      const left = 1 - ease("snappy", t);
      m.dy = 0.75 * left;
      m.turn = (i % 2 ? 10 : -10) * left;
      m.blur = 0.05 * left;
      m.scale = 0.5 + 0.5 * ease("spring", t);
      m.opacity = Math.min(1, 3 * t);
    }
  } else if (enter === "slam") {
    t /= 0.13;
    if (t < 1) {
      m.scale = 1 + 1.3 * (1 - t) ** 2;
      m.blur = 0.1 * (1 - t);
      m.opacity = Math.min(1, 2 * t);
    } else if (t < 3) {
      // It shakes when it lands.
      m.dx = ((0.035 * (3 - t)) / 2) * (Math.trunc(t * 4) % 2 ? 1 : -1);
      m.dy = ((0.025 * (3 - t)) / 2) * (Math.trunc(t * 3) % 2 ? 1 : -1);
    }
  } else {
    t /= 0.3;
    if (t < 1) {
      const left = 1 - ease("snappy", t);
      m.dy = (enter === "drop" && i === 0 ? -1.5 : 1.5) * left;
      m.blur = 0.22 * left;
      m.opacity = Math.min(1, 2.5 * t);
    }
  }
  const over = 1 - (length - k) / Math.max(1, Math.min(LEAVES * fps, length / 3));
  if (over > 0) {
    m.opacity *= 1 - over;
    m.scale *= 1 - 0.12 * over;
    m.blur += 0.12 * over;
  }
  return m;
} // prettier-ignore

/** The words grow slowly for as long as they are there. */
export const drift = (k: number, length: number) => 1 + (0.05 * k) / Math.max(1, length);

type Sheet = { canvas: OffscreenCanvas; x: number; y: number };
const sheets = new Map<string, [under: Sheet, over: Sheet]>();

/** The edge with its glow, and the letters that lie on it. */
function paint(letters: Letter[], name: string, font: string, size: number): [Sheet, Sheet] {
  const key = JSON.stringify([letters, name, font, size]);
  const known = sheets.get(key);
  if (known) return known;
  const d = DESIGNS[name]!;
  const probe = new OffscreenCanvas(1, 1).getContext("2d")!;
  probe.font = `${size}px "${font}"`;
  const room = size * (d.outline + d.depth + 0.4);
  const boxes = letters.map((l) => {
    const m = probe.measureText(l.text);
    return [
      l.x - m.actualBoundingBoxLeft, l.y - m.actualBoundingBoxAscent,
      l.x + m.actualBoundingBoxRight, l.y + m.actualBoundingBoxDescent,
    ] as const; // prettier-ignore
  });
  const x = Math.floor(Math.min(...boxes.map((b) => b[0])) - room);
  const y = Math.floor(Math.min(...boxes.map((b) => b[1])) - room);
  const wide = Math.ceil(Math.max(...boxes.map((b) => b[2])) + room) - x;
  const tall = Math.ceil(Math.max(...boxes.map((b) => b[3])) + room) - y;
  const sheet = (): [OffscreenCanvas, OffscreenCanvasRenderingContext2D] => {
    const canvas = new OffscreenCanvas(wide, tall);
    const g = canvas.getContext("2d")!;
    g.font = probe.font;
    g.lineJoin = "round";
    return [canvas, g];
  };
  const ink = (colour: string, outline: number, down = 0) => {
    const [canvas, g] = sheet();
    g.fillStyle = g.strokeStyle = colour;
    g.lineWidth = 2 * outline * size;
    for (const l of letters) {
      if (outline) g.strokeText(l.text, l.x - x, l.y - y + down);
      g.fillText(l.text, l.x - x, l.y - y + down);
    }
    return canvas;
  };
  const [under, u] = sheet();
  u.globalAlpha = d.shine;
  u.filter = `blur(${0.11 * size}px)`;
  u.drawImage(ink(d.glow, d.outline, d.depth * size), 0, 0);
  u.globalAlpha = 1;
  if (!d.depth) {
    // Light, not a shadow.
    u.filter = `blur(${0.04 * size}px)`;
    u.drawImage(ink(d.glow, 0.02), 0, 0);
  }
  u.filter = "none";
  const steps = Math.max(1, Math.round((d.depth * size) / 2));
  for (let n = steps; n >= 0; n--)
    u.drawImage(ink(d.edge, d.outline, (d.depth * size * n) / steps), 0, 0);
  const [over, o] = sheet();
  for (const l of letters) {
    const [high, low] = d.fills[l.line % d.fills.length]!;
    // From the top of the capitals to the baseline.
    const fill = o.createLinearGradient(0, l.y - y - 0.72 * size, 0, l.y - y);
    fill.addColorStop(0, high);
    fill.addColorStop(1, low);
    o.fillStyle = fill;
    o.fillText(l.text, l.x - x, l.y - y);
  }
  const made: [Sheet, Sheet] = [{ canvas: under, x, y }, { canvas: over, x, y }];
  if (sheets.size > 80) sheets.clear();
  sheets.set(key, made);
  return made;
}

export function drawBigText(g: CanvasRenderingContext2D, d: Drawing, fps: number) {
  const { width, height } = g.canvas;
  const [k, length] = d.at;
  const p = d.params;
  const text = shownBig(p.text, p.design);
  const font = designFont(text, p.design);
  g.font = `200px "${font}"`;
  const plan = bigLayout(text, (t) => g.measureText(t).width / 200, width, height, p.size, p.place);
  let parts = pieces(plan, p.enter);
  let motions = parts.map((_, i) => bigMotion(p.enter, i, parts.length, k, length, fps));
  const same = motions.every((m) => JSON.stringify(m) === JSON.stringify(motions[0]));
  if (same) [parts, motions] = [[plan.letters], motions.slice(0, 1)]; // they move as one
  const painted = parts.map((x) => paint(x, p.design, font, plan.size));
  g.save();
  const [cx, cy] = plan.centre;
  g.translate(cx, cy);
  g.scale(drift(k, length), drift(k, length));
  g.translate(-cx, -cy);
  // Every edge lies under every letter.
  for (const layer of [0, 1] as const)
    painted.forEach((sheet, i) => {
      const { canvas, x, y } = sheet[layer];
      if (motions[i]!.opacity > 0) drawMoved(g, canvas, x, y, motions[i]!, plan.size);
    });
  g.restore();
}
