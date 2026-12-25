// Arrows, circles, pictures and insets over the preview, as in backend/offcut/media/compose.py.

import { drawBigText } from "./bigtext.ts";
import { drawTitle } from "./captions.ts";
import type { Drawing } from "./look.ts";

const DARK = "#0c0c0e";
const LIGHT = "#ffffff";
// Points of an arrow that points right at (0, 0), in units of its length.
const ARROW = [
  [0, 0], [-0.42, -0.34], [-0.42, -0.13], [-1, -0.13], [-1, 0.13], [-0.42, 0.13], [-0.42, 0.34],
] as const; // prettier-ignore

export function drawOnTop(
  g: CanvasRenderingContext2D,
  d: Drawing,
  original: ImageBitmap,
  pictures: Map<string, ImageBitmap>,
  fps: number,
) {
  if (d.opacity <= 0 || d.size <= 0) return;
  const { width: w, height: h } = g.canvas;
  g.save();
  g.globalAlpha = Math.min(1, d.opacity);
  if (d.kind === "pip") inset(g, d, original);
  else if (d.kind === "bigText") drawBigText(g, d, fps);
  else if (d.kind === "title") drawTitle(g, d.params.text, d.params.place, w, h);
  else if (d.kind === "overlay") {
    const picture = pictures.get(d.params.assetId);
    if (picture) {
      const wide = d.size * w;
      const tall = (wide * picture.height) / picture.width;
      g.drawImage(picture, d.x * w - wide / 2, d.y * h - tall / 2, wide, tall);
    }
  } else {
    const size = d.size * h;
    // Drawn apart, so that a fading pointer does not show its outline through its colour.
    const reach = Math.ceil(size * 1.6 + 8);
    const sheet = new OffscreenCanvas(2 * reach, 2 * reach);
    const s = sheet.getContext("2d")!;
    s.translate(reach, reach);
    s.beginPath();
    if (d.kind === "circle") {
      s.arc(0, 0, size / 2, 0, 2 * Math.PI);
      for (const [thick, colour] of [[0.14, DARK], [0.07, d.params.colour]] as const) {
        s.strokeStyle = colour;
        s.lineWidth = size * thick;
        s.stroke();
      }
    } else {
      s.rotate(((d.params.angle + 180) * Math.PI) / 180);
      for (const [x, y] of ARROW) s.lineTo(x * size, y * size);
      s.closePath();
      s.lineJoin = "round";
      s.strokeStyle = DARK;
      s.lineWidth = size * 0.1;
      s.stroke();
      s.fillStyle = d.params.colour;
      s.fill();
    }
    const back = ((d.params.angle ?? 0) * Math.PI) / 180;
    const [x, y] = [d.x * w + d.away * h * Math.cos(back), d.y * h + d.away * h * Math.sin(back)];
    g.drawImage(sheet, x - reach, y - reach);
  }
  g.restore();
}

function inset(g: CanvasRenderingContext2D, d: Drawing, original: ImageBitmap) {
  const { width: w, height: h } = g.canvas;
  const { width: ow, height: oh } = original;
  const { corner, region } = d.params as { corner: string; region: number };
  const [wide, tall] = [d.size * w, (d.size * w * oh) / ow];
  const gap = 0.03 * h;
  const left = corner.endsWith("Left") ? gap : w - wide - gap;
  const top = corner.startsWith("top") ? gap : h - tall - gap;
  const edge = Math.max(1, 0.004 * h);
  const within = (v: number) => Math.min(Math.max(v, region / 2), 1 - region / 2) - region / 2;
  g.fillStyle = LIGHT;
  g.fillRect(left - edge, top - edge, wide + 2 * edge, tall + 2 * edge);
  g.drawImage(
    original, within(d.x) * ow, within(d.y) * oh, region * ow, region * oh, left, top, wide, tall,
  ); // prettier-ignore
}
