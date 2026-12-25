// Plays the edit from the proxy: the same frames, joins and fades as the final render.
// The audio clock drives playback and pictures follow it.

import { AUDIO_RATE, framesOf, frameToSample, sourceIn, type Asset } from "../edit/model.ts";
import { isKept, outputFrame, type Plan } from "../edit/plan.ts";
import { designFont, shownBig } from "./bigtext.ts";
import { drawCaption, fontFor, loadFonts, PRESETS, styleOf } from "./captions.ts";
import { FrameStore, SampleStore } from "./decode.ts";
import { drawOnTop } from "./drawings.ts";
import { Shader } from "./gl.ts";
import { isPlain, lookAt } from "./look.ts";
import {
  addSounds,
  applyGains,
  ducking,
  FADE,
  Stretch,
  type Pcm,
  type SoundFile,
  type Voice,
} from "./mix.ts";
import { RemoteFile } from "./mp4.ts";

const AHEAD = 1.2; // seconds of sound scheduled in advance
const BLOCK = AUDIO_RATE / 4;

/** `out` is the position in the finished video, or -1 on footage that is not in it. */
export type PlayerState = { frame: number; out: number; rate: number; waiting: boolean };

export class Player {
  state: PlayerState = { frame: 0, out: 0, rate: 0, waiting: false };
  onState?: (state: PlayerState) => void;
  onError?: (error: Error) => void;
  /** Pictures that were due but not decoded in time, since playback last started. */
  dropped = 0;

  private frames: FrameStore | null = null;
  private sounds = new Map<number, SampleStore>();
  private plan: Plan | null = null;
  private length = 0;
  private audible: number[] = [];
  private voice: Voice = { speech: [], level: -20 };
  private duck: ReturnType<typeof ducking> = [];
  private stretches = new Map<number, Stretch>();
  private assets = new Map<string, Asset>();
  private files = new Map<string, SoundFile>();
  private pictures = new Map<string, ImageBitmap>();
  private fetching = new Map<string, Promise<void>>();
  private shader: Shader | null = null;
  private shaderFailed = false;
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
    private assetUrl: (id: string) => Promise<string>,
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
      if (!rate && !this.frames!.get(frame)) this.paint(this.frames!.key(group)!, this.frames!.groupStart(group), this.state.out);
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
  setEdit(plan: Plan, assets: Asset[], audible: number[], voice: Voice) {
    this.plan = plan;
    this.length = plan.length;
    this.audible = audible;
    this.voice = voice;
    this.duck = ducking(plan, voice.speech);
    this.assets = new Map(assets.map((a) => [a.id, a]));
    const { frame, out, rate } = this.state;
    const same = out >= 0 && out < this.length && this.toSource(out) === frame;
    this.set({ out: same ? out : this.outOf(frame) });
    for (const id of this.assets.keys()) void this.fetchAsset(id);
    const fonts = new Set<string>();
    for (const { type, params } of plan.layers) {
      if (type === "caption") {
        const own = PRESETS[styleOf(params, plan.style).preset].font;
        fonts.add(own);
        const text = params.words.map((w: { text: string }) => w.text).join(" ");
        for (const sample of text.match(/[\u0250-\uffff]/g) ?? []) fonts.add(fontFor(sample, own));
      } else if (params.kind === "title") fonts.add(fontFor(params.text, PRESETS.boxed.font));
      else if (params.kind === "bigText")
        fonts.add(designFont(shownBig(params.text, params.design), params.design));
    }
    if (fonts.size)
      loadFonts(fonts).then(
        () => this.refresh(),
        () => this.onProblem?.("A font did not load, so some text looks different here."),
      );
    if (rate) void this.play(rate);
    else this.refresh();
  }

  /** Something that does not stop the preview. */
  onProblem?: (text: string) => void;

  /** Draw the current picture again. */
  private refresh() {
    if (!this.closed && !this.state.rate) this.draw(this.state.frame, this.state.out);
  }

  /** Sounds, music and pictures from the library, each loaded once. */
  private fetchAsset(id: string): Promise<void> {
    let found = this.fetching.get(id);
    const asset = this.assets.get(id);
    if (found || !asset) return found ?? Promise.resolve();
    found = (async () => {
      const response = await fetch(await this.assetUrl(id));
      if (!response.ok) throw new Error(`status ${response.status}`);
      if (asset.kind === "picture") {
        this.pictures.set(id, await createImageBitmap(await response.blob()));
        this.refresh();
        return;
      }
      const reader = new OfflineAudioContext(2, 1, AUDIO_RATE);
      const buffer = await reader.decodeAudioData(await response.arrayBuffer());
      const left = buffer.getChannelData(0);
      const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
      this.files.set(id, { asset, pcm: [left, right] });
    })().catch((e: Error) => {
      this.fetching.delete(id);
      this.onProblem?.(`“${asset.name}” is missing from the preview: ${e.message}`);
    });
    this.fetching.set(id, found);
    return found;
  }

  // --- positions ----------------------------------------------------------------------------

  private segmentAtOut(out: number): number {
    const segments = this.plan?.segments ?? [];
    let lo = 0;
    let hi = segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segments[mid]!.outStart <= out) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  toSource(out: number): number {
    const s = this.plan?.segments[this.segmentAtOut(out)];
    return s ? sourceIn(s, Math.max(0, Math.min(out - s.outStart, framesOf(s) - 1))) : 0;
  }

  /** Output position of a source frame; removed footage maps to the join after it. */
  toOutput(src: number): number {
    return this.plan ? outputFrame(this.plan.segments, src) : 0;
  }

  private outOf(frame: number): number {
    return this.plan && isKept(this.plan.segments, frame) ? this.toOutput(frame) : -1;
  }

  // --- still pictures -----------------------------------------------------------------------

  /** Show a position in the finished video. */
  showOut(out: number) {
    out = Math.min(Math.max(out, 0), this.length - 1);
    this.show(this.toSource(out), out);
  }

  /** Show any source frame, removed or not. While scrubbing, only the latest call matters. */
  show(frame: number, out?: number) {
    this.stop();
    frame = Math.min(Math.max(Math.round(frame), 0), this.total - 1);
    const back = frame < this.state.frame;
    const at = out ?? this.outOf(frame);
    this.set({ frame, out: at, rate: 0, waiting: false });
    const { frames } = this;
    if (!frames) return;
    const group = frames.groupOf(frame);
    const ahead = group + (back ? -1 : 1);
    const near = ahead >= 0 && frames.groupStart(ahead) < this.total ? [group, ahead] : [group];
    frames.want(near, true);
    if (this.draw(frame, at)) return;
    const key = frames.key(group);
    if (key) this.paint(key, frames.groupStart(group), at);
    void frames.ready(group).then((ok) => ok && this.state.frame === frame && this.refresh());
  }

  private draw(frame: number, out: number): boolean {
    const picture = this.frames?.get(frame);
    if (!picture) return false;
    this.paint(picture, frame, out, true);
    return true;
  }

  /** `out` decides which zooms, effects and captions are on the picture; -1 shows it bare. */
  private paint(picture: ImageBitmap, frame: number, out: number, exact = false) {
    const { canvas, plan } = this;
    const [width, height] = plan ? plan.size(picture.width, picture.height) : [picture.width, picture.height];
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const g = canvas.getContext("2d")!;
    let here = out < 0 || !plan ? [] : plan.layers.filter((l) => l.start <= out && out < l.end);
    if (out < 0 && plan && (width !== picture.width || height !== picture.height)) {
      // Removed footage is not in the edit, so all of it is shown.
      const params = { layout: "fill", x: 0.5, y: 0.5, path: [], shape: width / height, source: picture.width / picture.height };
      here = [{ opId: "", type: "reframe", start: -1, end: 0, params }];
    }
    const look = lookAt(here, out, this.fps);
    if (isPlain(look) || !this.shade(picture, look, out, [width, height])) {
      const scale = Math.min(width / picture.width, height / picture.height);
      const [w, h] = [picture.width * scale, picture.height * scale];
      g.fillRect(0, 0, width, height);
      g.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h);
    }
    else g.drawImage(this.shader!.canvas, 0, 0);
    for (const d of look.drawings) drawOnTop(g, d, picture, this.pictures, this.fps);
    for (const l of here)
      if (l.type === "caption") drawCaption(g, l.params, out - l.start, plan!.style, width, height, this.fps);
    canvas.dataset.frame = String(frame);
    canvas.dataset.out = exact ? String(out) : ""; // empty while a nearby picture stands in
  }

  private shade(...[picture, look, out, size]: Parameters<Shader["draw"]>): boolean {
    if (this.shaderFailed) return false;
    try {
      if (!this.shader || this.shader.lost) this.shader = new Shader();
      this.shader.draw(picture, look, out, size);
      return true;
    } catch (error) {
      this.shaderFailed = true;
      this.onProblem?.(
        `Zooms and effects are not shown here, but will be in the export. ${(error as Error).message}`,
      );
      return false;
    }
  }

  // --- playback -----------------------------------------------------------------------------

  pause() {
    this.stop();
    this.set({ rate: 0, waiting: false });
  }

  private stop() {
    this.run++;
    this.stretches = new Map(); // a mix still under way keeps its own
    cancelAnimationFrame(this.raf);
    for (const node of this.playing) node.stop();
    this.playing = [];
  }

  /** rate 1 or 2 plays with sound; a negative rate runs backwards without. */
  async play(rate = 1) {
    if (!this.frames || !this.length) return;
    this.stop();
    const run = this.run;
    let origin = this.state.out >= 0 ? this.state.out : this.toOutput(this.state.frame);
    if (rate > 0 && origin >= this.length - 1) origin = 0;
    this.dropped = 0;
    this.set({ frame: this.toSource(origin), out: origin, rate, waiting: true });

    try {
      this.audio ??= new AudioContext({ sampleRate: AUDIO_RATE });
      await this.audio.resume();
      const groups = this.upcoming(origin, rate);
      this.frames.want(groups);
      const first = rate > 0 && this.audibleAtAll ? this.mix(origin, 0) : null;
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
        this.showOut(rate > 0 ? this.length - 1 : 0);
        return;
      }
      if (out !== shown) {
        const frame = this.toSource(out);
        if (!this.draw(frame, out)) this.dropped++;
        this.set({ frame, out });
        this.frames!.want(this.upcoming(out, rate));
        shown = out;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** Groups needed for the next stretch of the edit, soonest first. */
  private upcoming(out: number, rate: number): number[] {
    const frames = this.frames!;
    const groups: number[] = [];
    const step = rate < 0 ? -1 : 1;
    const reach = Math.min(this.fps * 1.5 * Math.min(Math.abs(rate), 2), 120);
    let room = 170; // pictures; a little less than the store keeps
    for (let i = 0; i <= reach; i++) {
      const at = out + i * step;
      if (at < 0 || at >= this.length) break;
      const group = frames.groupOf(this.toSource(at));
      if (groups.includes(group)) continue;
      room -= Math.min(frames.groupStart(group + 1), this.total) - frames.groupStart(group);
      if (room < 0 && groups.length > 1) break;
      groups.push(group);
    }
    return groups;
  }

  private get audibleAtAll(): boolean {
    const { plan } = this;
    return Boolean(this.audible.length || plan?.sounds.length || plan?.music.length);
  }

  /** The recording's audible tracks together. */
  private readVoice = async (from: number, length: number): Promise<Pcm> => {
    const out: Pcm = [new Float32Array(length), new Float32Array(length)];
    for (const index of this.audible) {
      const data = await this.sounds.get(index)?.read(from, length);
      if (!data) continue;
      for (let ch = 0; ch < 2; ch++)
        for (let n = 0; n < length; n++) out[ch]![n]! += data[ch]![n]!;
    }
    return out;
  };

  /** A quarter second of finished sound starting `offset` samples after output frame `origin`. */
  async mix(origin: number, offset: number): Promise<Pcm> {
    const plan = this.plan!;
    const from = frameToSample(origin, this.tpf) + offset;
    const out: Pcm = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    const { segments, shifts } = plan;
    const last = segments.length - 1;
    for (let i = 0; this.audible.length && i <= last; i++) {
      const s = segments[i]!;
      const [early, late] = [shifts[i - 1] ?? 0, shifts[i] ?? 0];
      const begin = frameToSample(s.outStart + early, this.tpf);
      const end = frameToSample(s.outStart + framesOf(s) + late, this.tpf);
      if (end <= from || s.hold) continue;
      if (begin >= from + BLOCK) break;
      const a = Math.max(begin, from);
      const b = Math.min(end, from + BLOCK);
      let data: Pcm;
      if (s.speedIn === 100 && s.speedOut === 100)
        data = await this.readVoice(frameToSample(s.srcStart + early, this.tpf) + a - begin, b - a);
      else {
        let stretch = this.stretches.get(i);
        if (!stretch) this.stretches.set(i, (stretch = new Stretch(s, this.tpf, this.readVoice)));
        data = await stretch.get(a - begin, b - a);
      }
      const fade = Math.max(1, Math.min(FADE, (end - begin) >> 1));
      for (let n = 0; n < b - a; n++) {
        const at = a - begin + n;
        let gain = 1;
        if (i > 0 && at < fade) gain = at / fade;
        if (i < last && end - begin - 1 - at < fade) gain *= (end - begin - 1 - at) / fade;
        out[0][a - from + n]! += data[0][n]! * gain;
        out[1][a - from + n]! += data[1][n]! * gain;
      }
    }
    applyGains(plan.gains, out, from);
    const near = [
      ...plan.sounds.filter((c) => Math.abs(c.at - from) < 20 * AUDIO_RATE),
      ...plan.music.filter((c) => c.start < from + BLOCK && c.end > from),
    ];
    await Promise.all(near.map((c) => this.fetchAsset(c.asset)));
    addSounds(plan, this.voice, this.duck, this.files, out, from);
    return out;
  }

  private async schedule(run: number, origin: number, started: number, rate: number) {
    const ctx = this.audio!;
    const finish = frameToSample(this.length, this.tpf) - frameToSample(origin, this.tpf);
    try {
      for (let offset = 0; offset < finish && this.audibleAtAll; offset += BLOCK) {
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
    this.shader?.close();
    void this.audio?.close();
  }
}
