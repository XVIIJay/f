// Transcript editing: turning a selection of words into a frame-exact cut.

import { isRemoved, type Span } from "./model.ts";

export type Word = { start: number; end: number; text: string; confidence: number };

const TAIL = 0.1; // quiet kept after the previous word when there is a real pause
const LEAD = 0.08;
const PAUSE = 0.25;
const SEARCH = 0.06;

/** A word counts as removed when its middle is cut. */
export function wordRemoved(word: Word, removed: Span[], fps: number): boolean {
  return isRemoved(removed, Math.floor(((word.start + word.end) / 2) * fps));
}

/** The quietest moment near the join of two words, from waveform peaks at 100 per second. */
function quietest(from: number, to: number, peaks: Uint8Array | null): number {
  const middle = (from + to) / 2;
  if (!peaks) return middle;
  let best = middle;
  let level = Infinity;
  for (let i = Math.round((from - SEARCH) * 100); i <= Math.round((to + SEARCH) * 100); i++) {
    if (i < 1 || i + 1 >= peaks.length) continue;
    const here = peaks[i - 1]! + 2 * peaks[i]! + peaks[i + 1]!;
    const away = Math.abs(i / 100 - middle);
    if (here < level || (here === level && away < Math.abs(best - middle))) {
      level = here;
      best = i / 100;
    }
  }
  return best;
}

/** Frames to cut so that words[first..last] disappear and their neighbours stay whole. */
export function spanOfWords(
  words: Word[],
  first: number,
  last: number,
  fps: number,
  total: number,
  peaks: Uint8Array | null,
): Span {
  const before = words[first - 1]?.end ?? 0;
  const after = words[last + 1]?.start ?? total / fps;
  const a = words[first]!.start;
  const b = words[last]!.end;
  const start =
    first === 0 ? 0 : a - before > PAUSE ? before + TAIL : quietest(before, a, peaks);
  const end =
    last === words.length - 1
      ? total / fps
      : after - b > PAUSE
        ? after - LEAD
        : quietest(b, after, peaks);
  const from = Math.max(0, Math.round(start * fps));
  return [from, Math.min(total, Math.max(from + 1, Math.round(end * fps)))];
}
