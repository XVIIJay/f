// Mixes sounds and music for the preview, block by block, as backend/offcut/media/mix.py does for the
// finished video. Samples are positions in the finished video at 48 kHz.

import { AUDIO_RATE, framesOf, frameToSample, outputIn, type Asset, type Segment } from "../edit/model.ts";
import type { MusicCue, Plan, SoundCue } from "../edit/plan.ts";

export const FADE = Math.round(0.008 * AUDIO_RATE);
const GAIN_FADE = Math.round(0.01 * AUDIO_RATE);
const JOIN_SPEECH = Math.round(0.8 * AUDIO_RATE);
const DUCK_IN = Math.round(0.25 * AUDIO_RATE);
const DUCK_OUT = Math.round(0.5 * AUDIO_RATE);
const SOUND_DUCK_DB = 4;
const DROP = Math.round(0.6 * AUDIO_RATE);
const DROP_FADE = Math.round(0.15 * AUDIO_RATE);
const PIECE_FADE = Math.round(0.02 * AUDIO_RATE);
const END_FADE = Math.round(1.5 * AUDIO_RATE);
const WINDOW = 2048;
const HOP = WINDOW / 2;
const SEARCH = 480;
const STEP = 4;

export type Voice = { speech: [number, number][]; level: number };
export type Pcm = [left: Float32Array, right: Float32Array];
export type SoundFile = { asset: Asset; pcm: Pcm };
type Points = [at: number, amount: number][];

/** How far music is held down, from 0 to 1, as corner points. */
export function ducking(plan: Plan, speech: Voice["speech"]): Points {
  const { fps, tpf } = plan;
  const spans: [number, number][] = [];
  for (const s of plan.segments) {
    if (s.hold) continue;
    for (const [a, b] of speech) {
      const first = Math.max(s.srcStart, Math.floor(a * fps));
      const last = Math.min(s.srcEnd, Math.ceil(b * fps));
      if (last <= first) continue;
      const x = frameToSample(outputIn(s, first), tpf);
      const y = frameToSample(last < s.srcEnd ? outputIn(s, last) : s.outStart + framesOf(s), tpf);
      const previous = spans[spans.length - 1];
      if (previous && x - previous[1] < JOIN_SPEECH) previous[1] = Math.max(previous[1], y);
      else spans.push([x, y]);
    }
  }
  return spans.flatMap(([a, b]): Points => [
    [a - DUCK_IN, 0],
    [a, 1],
    [b, 1],
    [b + DUCK_OUT, 0],
  ]);
}

/** Reads corner points at rising positions. */
function reader(points: Points, from: number) {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]![0] <= from) lo = mid + 1;
    else hi = mid;
  }
  let i = lo; // the first point after the position
  return (at: number) => {
    while (i < points.length && points[i]![0] <= at) i++;
    const next = points[i];
    const last = points[i - 1];
    if (!last) return next ? next[1] : 0;
    if (!next) return last[1];
    return last[1] + ((next[1] - last[1]) * (at - last[0])) / (next[0] - last[0]);
  };
}

const power = (db: number) => 10 ** (db / 20);

function addSound(cue: SoundCue, file: SoundFile, level: number, duck: Points, out: Pcm, from: number) {
  const ratio = 1 + cue.pitchPercent / 100;
  const size = file.pcm[0].length;
  const length = ratio === 1 ? size : Math.floor(size / ratio);
  const start = cue.at - Math.floor(file.asset.transient / ratio + 0.5);
  const a = Math.max(from, start, 0);
  const b = Math.min(from + out[0].length, start + length);
  if (b <= a) return;
  const held = reader(duck, cue.at)(cue.at);
  const gain = power(level + cue.gainDb - SOUND_DUCK_DB * held - file.asset.levelDb);
  for (let ch = 0; ch < 2; ch++) {
    const pcm = file.pcm[ch]!;
    for (let n = a; n < b; n++) {
      const at = (n - start) * ratio;
      const i = Math.floor(at);
      const here = pcm[i] ?? 0;
      out[ch]![n - from]! += gain * (here + ((pcm[i + 1] ?? here) - here) * (at - i));
    }
  }
}

function addMusic(cue: MusicCue, file: SoundFile, level: number, duck: Points, out: Pcm, from: number) {
  const base = power(level + cue.gainDb - file.asset.levelDb);
  const length = cue.end - cue.start;
  const lo = Math.max(from, cue.start) - cue.start;
  const hi = Math.min(from + out[0].length, cue.end) - cue.start;
  if (hi <= lo) return;
  const size = file.pcm[0].length;
  const shape = new Float32Array(hi - lo).fill(1);
  const last = cue.pieces[cue.pieces.length - 1];
  if (last && last[1] < file.asset.samples) {
    const n = Math.min(END_FADE, length);
    for (let i = Math.max(lo, length - n); i < hi; i++)
      shape[i - lo]! *= n > 1 ? 1 - (i - length + n) / (n - 1) : 1;
  }
  for (const d of cue.drops) {
    const b = d - cue.start;
    const a = b - DROP - DROP_FADE;
    for (let i = Math.max(lo, a, 0); i < Math.min(hi, b); i++)
      shape[i - lo]! *= Math.max(0, 1 - (i - a) / DROP_FADE);
  }
  const held = reader(duck, cue.start + lo);
  for (let i = lo; i < hi; i++)
    shape[i - lo]! *= base * power(-cue.duckDb * held(cue.start + i));

  let at = 0;
  cue.pieces.forEach(([a, b], k) => {
    const extra = k < cue.pieces.length - 1 ? PIECE_FADE : 0;
    const whole = Math.min(b - a + extra, length - at, size - a);
    const tail = extra && whole > b - a ? whole - (b - a) : 0;
    for (let i = Math.max(lo, at); i < Math.min(hi, at + whole); i++) {
      const n = i - at;
      let gain = shape[i - lo]!;
      if (k > 0 && n < PIECE_FADE) gain *= Math.sqrt(n / PIECE_FADE);
      if (tail && n >= whole - tail) gain *= Math.sqrt(1 - (n - whole + tail) / PIECE_FADE);
      out[0][cue.start + i - from]! += file.pcm[0][a + n]! * gain;
      out[1][cue.start + i - from]! += file.pcm[1][a + n]! * gain;
    }
    at += b - a;
  });
}

/** Add every sound and piece of music that plays in this block. Files not loaded yet are skipped. */
export function addSounds(
  plan: Plan,
  voice: Voice,
  duck: Points,
  files: Map<string, SoundFile>,
  out: Pcm,
  from: number,
) {
  for (const cue of plan.sounds) {
    const file = files.get(cue.asset);
    if (file) addSound(cue, file, voice.level, duck, out, from);
  }
  for (const cue of plan.music) {
    const file = files.get(cue.asset);
    if (file) addMusic(cue, file, voice.level, duck, out, from);
  }
}

/** Changes to the recording's own level. */
export function applyGains(gains: Plan["gains"], out: Pcm, from: number) {
  for (const [a, b, db] of gains) {
    const fade = Math.max(1, Math.min(GAIN_FADE, (b - a) >> 1));
    const full = power(db) - 1;
    for (let n = Math.max(a, from); n < Math.min(b, from + out[0].length); n++) {
      const gain = 1 + full * Math.min(1, (n - a) / fade, (b - n) / fade);
      out[0][n - from]! *= gain;
      out[1][n - from]! *= gain;
    }
  }
}

/** Reads the recording, all audible tracks together. */
export type Read = (from: number, length: number) => Promise<Pcm>;

/**
 * The recording at another speed and the same pitch. Works like stretch() in mix.py, but starts at any
 * point, so that playback does not have to wait for a whole passage.
 */
export class Stretch {
  private at = -1; // output position of the last window
  private previous: number | null = null; // where it was taken from
  private held: { at: number; pcm: Pcm } | null = null;
  private tail: Pcm = [new Float32Array(HOP), new Float32Array(HOP)];
  private window = Float32Array.from(
    { length: WINDOW },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW),
  );
  private start: number;
  private size: number;
  private segment: Segment;
  private tpf: number;
  private read: Read;

  constructor(segment: Segment, tpf: number, read: Read) {
    [this.segment, this.tpf, this.read] = [segment, tpf, read];
    this.start = frameToSample(segment.srcStart, tpf);
    this.size = Math.round(((segment.srcEnd - segment.srcStart) * tpf * AUDIO_RATE) / 705_600_000);
  }

  private place(out: number): number {
    const { segment: s } = this;
    const frame = (this.tpf * AUDIO_RATE) / 705_600_000;
    const n = framesOf(s);
    const [p0, p1] = [s.speedIn / 100, s.speedOut / 100];
    const k = out / frame;
    return Math.round(Math.min(p0 * k + ((p1 - p0) * k * k) / (2 * n), s.srcEnd - s.srcStart) * frame);
  }

  /** Source samples relative to the segment; silence outside it. */
  private async part(from: number, length: number): Promise<Pcm> {
    const out: Pcm = [new Float32Array(length), new Float32Array(length)];
    const a = Math.max(from, 0);
    const b = Math.min(from + length, this.size);
    if (b > a) {
      const got = await this.read(this.start + a, b - a);
      out.forEach((o, ch) => o.set(got[ch]!, a - from));
    }
    return out;
  }

  /** `length` samples from `at` on, counted from the start of the segment in the finished video. */
  async get(at: number, length: number): Promise<Pcm> {
    const out: Pcm = [new Float32Array(length), new Float32Array(length)];
    for (let base = Math.floor(at / HOP) * HOP; base < at + length; base += HOP) {
      if (this.held?.at !== base) this.held = { at: base, pcm: await this.block(base) };
      const a = Math.max(at, base);
      const b = Math.min(at + length, base + HOP);
      this.held.pcm.forEach((d, ch) => out[ch]!.set(d.subarray(a - base, b - base), a - at));
    }
    return out;
  }

  /** Samples between two windows, which are finished once both are laid. */
  private async block(base: number): Promise<Pcm> {
    if (this.at !== base) {
      this.previous = null;
      await this.step(base);
    }
    return this.step(base + HOP);
  }

  /** Lay the window centred at `at` over the last one. Returns the HOP samples before `at`. */
  private async step(at: number): Promise<Pcm> {
    const centre = Math.min(this.place(at), this.size) - HOP;
    let best = centre;
    if (this.previous !== null) {
      const goal = await this.part(this.previous + HOP, HOP);
      const near = await this.part(centre - SEARCH, 2 * SEARCH + HOP);
      const mono = (p: Pcm, i: number) => p[0][i]! + p[1][i]!;
      let top = -Infinity;
      for (let shift = 0; shift < 2 * SEARCH; shift += STEP) {
        let match = 0;
        let loud = 0;
        for (let i = 0; i < HOP; i += STEP) {
          const v = mono(near, shift + i);
          match += v * mono(goal, i);
          loud += v * v;
        }
        const score = match / (Math.sqrt(loud) + 2e-6);
        if (score > top) [top, best] = [score, centre - SEARCH + shift];
      }
    }
    const grain = await this.part(best, WINDOW);
    const done: Pcm = [new Float32Array(HOP), new Float32Array(HOP)];
    const tail: Pcm = [new Float32Array(HOP), new Float32Array(HOP)];
    for (let ch = 0; ch < 2; ch++)
      for (let i = 0; i < HOP; i++) {
        done[ch]![i] = this.tail[ch]![i]! + grain[ch]![i]! * this.window[i]!;
        tail[ch]![i] = grain[ch]![i + HOP]! * this.window[i + HOP]!;
      }
    this.tail = tail;
    this.previous = best;
    this.at = at;
    return done;
  }
}
