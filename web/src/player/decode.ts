// Decodes the proxy into exact frames and the audio previews into exact samples.

import type { Mp4Track, RemoteFile } from "./mp4.ts";

const MAX_FRAMES = 180;
const MAX_KEYS = 40;
const SECOND = 48_000;
const PACKET = 1024;

/**
 * Decoded pictures, one group of frames at a time. While scrubbing, the first picture of a group is
 * delivered on its own first, since it costs a fraction of the whole group.
 */
export class FrameStore {
  private groups = new Map<number, ImageBitmap[]>();
  private wanted: number[] = [];
  private busy = false;
  private waiting = new Map<number, ((ok: boolean) => void)[]>();
  private decoder: VideoDecoder | null = null;
  private output: ((frame: VideoFrame) => void) | null = null;
  private closed = false;
  private keys = new Map<number, ImageBitmap>();
  private scrubbing = false;
  private decoding = -1;
  private single = false;
  private failure: Error | null = null;
  onError?: (error: Error) => void;
  onKey?: (group: number) => void;

  constructor(
    private file: RemoteFile,
    private track: Mp4Track,
  ) {}

  key(group: number): ImageBitmap | undefined {
    return this.groups.get(group)?.[0] ?? this.keys.get(group);
  }

  get frames(): number {
    return this.track.sizes.length;
  }

  /** Which independently decodable group holds a frame. */
  groupOf(frame: number): number {
    const { keys } = this.track;
    let lo = 0;
    let hi = keys.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (keys[mid]! <= frame) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  groupStart(group: number): number {
    return this.track.keys[group] ?? this.frames;
  }

  get(frame: number): ImageBitmap | undefined {
    const group = this.groupOf(frame);
    return this.groups.get(group)?.[frame - this.groupStart(group)];
  }

  /** Replace the wish list. Work that nobody wants any more is never started. */
  want(groups: number[], scrubbing = false) {
    this.wanted = groups;
    this.scrubbing = scrubbing;
    // A single keyframe is always finished: during a fast drag it is the only thing to show.
    if (this.decoding >= 0 && !this.single && !groups.includes(this.decoding)) this.abandon();
    for (const [group, resolvers] of this.waiting) {
      if (groups.includes(group)) continue;
      this.waiting.delete(group);
      for (const r of resolvers) r(false);
    }
    void this.work();
  }

  /** Resolves true once the group is decoded, or false if it stopped being wanted. */
  ready(group: number): Promise<boolean> {
    if (this.groups.has(group)) return Promise.resolve(true);
    return new Promise((resolve) => {
      this.waiting.set(group, [...(this.waiting.get(group) ?? []), resolve]);
    });
  }

  private async work() {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      for (;;) {
        const group = this.wanted.find((g) => !this.groups.has(g));
        if (group === undefined || this.closed) break;
        if (this.scrubbing && !this.keys.has(group)) {
          const from = this.groupStart(group);
          const [key] = (await this.decode(group, from, from + 1)) ?? [];
          if (key && !this.closed) this.addKey(group, key);
          continue; // the pointer may have moved on
        }
        const frames = await this.decode(group, this.groupStart(group), this.groupStart(group + 1));
        if (!frames) continue;
        if (this.closed) {
          frames.forEach((f) => f.close());
          break;
        }
        this.groups.set(group, frames);
        this.evict();
        for (const r of this.waiting.get(group) ?? []) r(true);
        this.waiting.delete(group);
      }
    } catch (error) {
      this.wanted = [];
      this.decoder = null;
      for (const resolvers of this.waiting.values()) for (const r of resolvers) r(false);
      this.waiting.clear();
      if (!this.closed) this.onError?.(error as Error);
    } finally {
      this.busy = false;
    }
  }

  private addKey(group: number, picture: ImageBitmap) {
    this.keys.set(group, picture);
    if (this.keys.size > MAX_KEYS) {
      const oldest = this.keys.keys().next().value!;
      this.keys.get(oldest)!.close();
      this.keys.delete(oldest);
    }
    this.onKey?.(group);
  }

  /** Stop decoding a group nobody wants any more. */
  private abandon() {
    this.decoding = -1;
    if (this.decoder?.state === "configured") this.decoder.reset();
  }

  private evict() {
    let count = 0;
    for (const g of this.groups.values()) count += g.length;
    for (const [key, group] of this.groups) {
      if (count <= MAX_FRAMES) return;
      if (this.wanted.includes(key)) continue;
      count -= group.length;
      group.forEach((f) => f.close());
      this.groups.delete(key);
    }
  }

  /** Frames [from, to) of a group, or null if they stopped being wanted on the way. */
  private async decode(group: number, from: number, to: number): Promise<ImageBitmap[] | null> {
    const { offsets, sizes, codec, description } = this.track;
    this.decoding = group;
    this.single = to - from === 1;
    const samples = await Promise.all(
      Array.from({ length: to - from }, (_, i) =>
        this.file.read(offsets[from + i]!, sizes[from + i]!),
      ),
    );
    if (this.decoding !== group || this.closed) return null;
    const bitmaps: Promise<ImageBitmap>[] = [];
    this.output = (frame) => {
      const index = bitmaps.length;
      bitmaps[index] = createImageBitmap(frame).finally(() => frame.close());
    };
    this.failure = null;
    if (!this.decoder || this.decoder.state === "closed")
      this.decoder = new VideoDecoder({
        output: (frame) => this.output?.(frame),
        error: (e) => (this.failure = e),
      });
    if (this.decoder.state === "unconfigured") this.decoder.configure({ codec, description });
    samples.forEach((data, i) =>
      this.decoder!.decode(
        new EncodedVideoChunk({ type: i ? "delta" : "key", timestamp: (from + i) * 1000, data }),
      ),
    );
    const finished = await this.decoder.flush().then(
      () => true,
      () => false,
    );
    if (this.decoding !== group || this.closed) {
      void Promise.allSettled(bitmaps).then((done) =>
        done.forEach((d) => d.status === "fulfilled" && d.value.close()),
      );
      return null;
    }
    this.decoding = -1;
    if (!finished || this.failure) throw this.failure ?? new Error("The preview stopped decoding.");
    if (bitmaps.length !== to - from) throw new Error("The preview is missing frames.");
    return Promise.all(bitmaps);
  }

  close() {
    this.closed = true;
    if (this.decoder?.state !== "closed") this.decoder?.close();
    for (const g of this.groups.values()) g.forEach((f) => f.close());
    this.groups.clear();
    this.keys.forEach((k) => k.close());
    this.keys.clear();
    for (const resolvers of this.waiting.values()) for (const r of resolvers) r(false);
    this.waiting.clear();
  }
}

/** One audio track as 48 kHz stereo, decoded a second at a time. */
export class SampleStore {
  private seconds = new Map<number, Promise<Float32Array[]>>();

  constructor(
    private file: RemoteFile,
    private track: Mp4Track,
  ) {}

  /** Source samples [from, from + length). Outside the file is silence. */
  async read(from: number, length: number): Promise<Float32Array[]> {
    const out = [new Float32Array(length), new Float32Array(length)];
    const first = Math.floor(from / SECOND);
    const last = Math.floor((from + length - 1) / SECOND);
    for (let s = first; s <= last; s++) {
      const data = await this.second(s);
      const base = s * SECOND;
      const a = Math.max(from, base);
      const b = Math.min(from + length, base + SECOND);
      out.forEach((o, ch) => o.set(data[ch]!.subarray(a - base, b - base), a - from));
    }
    return out;
  }

  private second(index: number): Promise<Float32Array[]> {
    let found = this.seconds.get(index);
    if (found) this.seconds.delete(index);
    else {
      found = this.decode(index);
      found.catch(() => this.seconds.delete(index));
    }
    this.seconds.set(index, found);
    if (this.seconds.size > 40) this.seconds.delete(this.seconds.keys().next().value!);
    return found;
  }

  private async decode(index: number): Promise<Float32Array[]> {
    const { offsets, sizes, codec, description, start } = this.track;
    const out = [new Float32Array(SECOND), new Float32Array(SECOND)];
    const begin = index * SECOND + start; // in media samples
    const firstNeeded = Math.floor(begin / PACKET);
    const from = Math.max(0, firstNeeded - 2); // AAC packets overlap, so the first is not exact
    const to = Math.min(sizes.length, Math.floor((begin + SECOND - 1) / PACKET) + 2);
    if (from >= to) return out;
    const packets = await Promise.all(
      Array.from({ length: to - from }, (_, i) =>
        this.file.read(offsets[from + i]!, sizes[from + i]!),
      ),
    );
    let failure: Error | null = null;
    const decoder = new AudioDecoder({
      error: (e) => (failure = e),
      output: (data) => {
        const packet = Math.round((data.timestamp * SECOND) / 1e6 / PACKET);
        if (packet >= firstNeeded) {
          const at = packet * PACKET - begin;
          const skip = Math.max(0, -at);
          const count = Math.min(data.numberOfFrames - skip, SECOND - at - skip);
          if (count > 0)
            out.forEach((o, ch) =>
              data.copyTo(o.subarray(at + skip, at + skip + count), {
                planeIndex: Math.min(ch, data.numberOfChannels - 1),
                frameOffset: skip,
                frameCount: count,
                format: "f32-planar",
              }),
            );
        }
        data.close();
      },
    });
    decoder.configure({ codec, description, sampleRate: SECOND, numberOfChannels: 2 });
    packets.forEach((data, i) =>
      decoder.decode(
        new EncodedAudioChunk({
          type: "key",
          timestamp: Math.round(((from + i) * PACKET * 1e6) / SECOND),
          data,
        }),
      ),
    );
    await decoder.flush();
    decoder.close();
    if (failure) throw failure;
    return out;
  }
}
