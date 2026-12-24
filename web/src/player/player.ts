// Plays the edit from the proxy: the same frames, joins and fades as the final render.
// The audio clock drives playback and pictures follow it.

import { AUDIO_RATE, frameToSample, type Segment } from "../edit/model.ts";
import { FrameStore, SampleStore } from "./decode.ts";
import { RemoteFile } from "./mp4.ts";

const FADE = Math.round(0.008 * AUDIO_RATE); // as in render.py
const AHEAD = 1.2; // seconds of sound scheduled in advance
const BLOCK = AUDIO_RATE / 4;

export type PlayerState = { frame: number; rate: number; waiting: boolean };

export class Player {
  state: PlayerState = { frame: 0, rate: 0, waiting: false };
  onState?: (state: PlayerState) => void;
  onError?: (error: Error) => void;
  /** Pictures that were due but not decoded in time, since playback last started. */
  dropped = 0;

  private frames: FrameStore | null = null;
  private sounds = new Map<number, SampleStore>();
  private segments: Segment[] = [];
  private length = 0;
  private audible: number[] = [];
  private audio: AudioContext | null = null;
  private playing: AudioBufferSourceNode[] = [];
  private run = 0; // increases whenever playback starts or stops
  private raf = 0;
  private closed = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private total: number,
    private tpf: number,
    private fps: number,
  ) {}

  async load(url: (kind: string, fresh: boolean) => Promise<string>, tracks: number[]) {
    const proxy = new RemoteFile((fresh) => url("proxy", fresh));
    const found = await proxy.tracks();
    if (this.closed) return;
    const video = found.find((t) => t.kind === "video");
    if (!video) throw new Error("The preview has no picture.");
    this.frames = new FrameStore(proxy, video);
    this.frames.onError = (e) => this.fail(e);
    this.frames.onKey = (group) => {
      // A picture close to the pointer now beats the exact one later, which follows.
      const { frame, rate } = this.state;
      if (!rate && !this.frames!.get(frame)) this.paint(this.frames!.key(group)!, this.frames!.groupStart(group));
    };
    for (const index of tracks) {
      const file = index === 0 ? proxy : new RemoteFile((f) => url(`preview${index}`, f));
      const audio = (index === 0 ? found : await file.tracks()).find((t) => t.kind === "audio");
      if (audio) this.sounds.set(index, new SampleStore(file, audio));
    }
    if (!this.closed) this.show(this.state.frame);
  }

  private fail(error: Error) {
    this.pause();
    this.onError?.(error);
  }

  private set(next: Partial<PlayerState>) {
    this.state = { ...this.state, ...next };
    this.onState?.(this.state);
  }

  /** Change the edit. Playback continues from the same picture. */
  setEdit(segments: Segment[], audible: number[]) {
    this.segments = segments;
    const last = segments[segments.length - 1];
    this.length = last ? last.outStart + last.srcEnd - last.srcStart : 0;
    this.audible = audible;
    if (this.state.rate) void this.play(this.state.rate);
  }

  // --- positions ----------------------------------------------------------------------------

  private segmentAtOut(out: number): number {
    let lo = 0;
    let hi = this.segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.segments[mid]!.outStart <= out) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  toSource(out: number): number {
    const s = this.segments[this.segmentAtOut(out)];
    return s ? Math.min(s.srcStart + out - s.outStart, s.srcEnd - 1) : 0;
  }

  /** Output position of a source frame; removed footage maps to the join after it. */
  toOutput(src: number): number {
    for (const s of this.segments) {
      if (src < s.srcStart) return s.outStart;
      if (src < s.srcEnd) return s.outStart + src - s.srcStart;
    }
    return this.length;
  }

  // --- still pictures -----------------------------------------------------------------------

  /** Show any source frame, removed or not. While scrubbing, only the latest call matters. */
  show(frame: number) {
    this.stop();
    frame = Math.min(Math.max(Math.round(frame), 0), this.total - 1);
    const back = frame < this.state.frame;
    this.set({ frame, rate: 0, waiting: false });
    const { frames } = this;
    if (!frames) return;
    const group = frames.groupOf(frame);
    const ahead = group + (back ? -1 : 1);
    const near = ahead >= 0 && frames.groupStart(ahead) < this.total ? [group, ahead] : [group];
    frames.want(near, true);
    if (this.draw(frame)) return;
    const key = frames.key(group);
    if (key) this.paint(key, frames.groupStart(group));
    void frames.ready(group).then((ok) => ok && this.state.frame === frame && this.draw(frame));
  }

  private draw(frame: number): boolean {
    const picture = this.frames?.get(frame);
    if (!picture) return false;
    this.paint(picture, frame);
    return true;
  }

  private paint(picture: ImageBitmap, frame: number) {
    if (this.canvas.width !== picture.width) this.canvas.width = picture.width;
    if (this.canvas.height !== picture.height) this.canvas.height = picture.height;
    this.canvas.getContext("2d")!.drawImage(picture, 0, 0);
    this.canvas.dataset.frame = String(frame);
  }

  // --- playback -----------------------------------------------------------------------------

  pause() {
    this.stop();
    this.set({ rate: 0, waiting: false });
  }

  private stop() {
    this.run++;
    cancelAnimationFrame(this.raf);
    for (const node of this.playing) node.stop();
    this.playing = [];
  }

  /** rate 1 or 2 plays with sound; a negative rate runs backwards without. */
  async play(rate = 1) {
    if (!this.frames || !this.length) return;
    this.stop();
    const run = this.run;
    let origin = this.toOutput(this.state.frame);
    if (rate > 0 && origin >= this.length - 1) origin = 0;
    this.dropped = 0;
    this.set({ frame: this.toSource(origin), rate, waiting: true });

    try {
      this.audio ??= new AudioContext({ sampleRate: AUDIO_RATE });
      await this.audio.resume();
      const groups = this.upcoming(origin, rate);
      this.frames.want(groups);
      const first = rate > 0 && this.audible.length ? this.mix(origin, 0) : null;
      const [ok] = await Promise.all([this.frames.ready(groups[0]!), first]);
      if (!ok || run !== this.run) return;
    } catch (error) {
      if (run === this.run) this.fail(error as Error);
      return;
    }

    const started = this.audio.currentTime + 0.05;
    this.set({ waiting: false });
    if (rate > 0) void this.schedule(run, origin, started, rate);
    let shown = -1;
    const tick = () => {
      if (run !== this.run) return;
      const elapsed = Math.max(0, this.audio!.currentTime - started);
      const out = origin + Math.floor(elapsed * this.fps * rate + 1e-6);
      if (out >= this.length || out < 0) {
        this.show(rate > 0 ? this.toSource(this.length - 1) : this.toSource(0));
        return;
      }
      if (out !== shown) {
        const frame = this.toSource(out);
        if (!this.draw(frame)) this.dropped++;
        this.set({ frame });
        this.frames!.want(this.upcoming(out, rate));
        shown = out;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** Groups needed for the next stretch of the edit, soonest first. */
  private upcoming(out: number, rate: number): number[] {
    const { frames } = this;
    const groups: number[] = [];
    const step = rate < 0 ? -1 : 1;
    const reach = Math.min(this.fps * 1.5 * Math.min(Math.abs(rate), 2), 120);
    for (let i = 0; i <= reach; ) {
      const at = out + i * step;
      if (at < 0 || at >= this.length) break;
      const s = this.segments[this.segmentAtOut(at)]!;
      const src = s.srcStart + at - s.outStart;
      const group = frames!.groupOf(src);
      if (!groups.includes(group)) groups.push(group);
      // Jump to the next group or segment, whichever comes first.
      i +=
        step > 0
          ? Math.min(frames!.groupStart(group + 1), s.srcEnd) - src
          : src - Math.max(frames!.groupStart(group), s.srcStart) + 1;
    }
    return groups;
  }

  /** A quarter second of finished sound starting `offset` samples after output frame `origin`. */
  async mix(origin: number, offset: number): Promise<Float32Array[]> {
    const from = frameToSample(origin, this.tpf) + offset;
    const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    const last = this.segments.length - 1;
    for (let i = 0; i <= last; i++) {
      const s = this.segments[i]!;
      const begin = frameToSample(s.outStart, this.tpf);
      const end = frameToSample(s.outStart + s.srcEnd - s.srcStart, this.tpf);
      if (end <= from) continue;
      if (begin >= from + BLOCK) break;
      const a = Math.max(begin, from);
      const b = Math.min(end, from + BLOCK);
      const src = frameToSample(s.srcStart, this.tpf) + a - begin;
      const fade = Math.max(1, Math.min(FADE, (end - begin) >> 1));
      for (const index of this.audible) {
        const store = this.sounds.get(index);
        if (!store) continue;
        const data = await store.read(src, b - a);
        for (let ch = 0; ch < 2; ch++) {
          for (let n = 0; n < b - a; n++) {
            const at = a - begin + n;
            let gain = 1;
            if (i > 0 && at < fade) gain = at / fade;
            if (i < last && end - begin - 1 - at < fade) gain *= (end - begin - 1 - at) / fade;
            out[ch]![a - from + n]! += data[ch]![n]! * gain;
          }
        }
      }
    }
    return out;
  }

  private async schedule(run: number, origin: number, started: number, rate: number) {
    const ctx = this.audio!;
    const finish = frameToSample(this.length, this.tpf) - frameToSample(origin, this.tpf);
    try {
      for (let offset = 0; offset < finish && this.audible.length; offset += BLOCK) {
        const when = started + offset / AUDIO_RATE / rate;
        while (run === this.run && when - ctx.currentTime > AHEAD)
          await new Promise((r) => setTimeout(r, 100));
        if (run !== this.run) return;
        const data = await this.mix(origin, offset);
        if (run !== this.run) return;
        if (when < ctx.currentTime) {
          // The network fell behind. Start again from here instead of playing out of step.
          void this.play(rate);
          return;
        }
        const buffer = ctx.createBuffer(2, BLOCK, AUDIO_RATE);
        data.forEach((d, ch) => buffer.copyToChannel(d as Float32Array<ArrayBuffer>, ch));
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.playbackRate.value = rate;
        node.connect(ctx.destination);
        node.start(when);
        this.playing.push(node);
        node.onended = () => (this.playing = this.playing.filter((n) => n !== node));
      }
    } catch (error) {
      if (run === this.run) this.fail(error as Error);
    }
  }

  close() {
    this.closed = true;
    this.stop();
    this.frames?.close();
    void this.audio?.close();
  }
}
