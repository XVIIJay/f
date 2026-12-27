// Reads the sample tables of the MP4 files Offcut's own workers write (index at the front, no
// fragments) and fetches samples by byte range. Not a general MP4 reader.

export type Mp4Track = {
  kind: "video" | "audio";
  codec: string;
  description: Uint8Array;
  timescale: number;
  /** Media time where presentation starts (AAC encoder delay). */
  start: number;
  offsets: Float64Array;
  sizes: Uint32Array;
  /** Indexes of samples that decode on their own. Empty means all of them. */
  keys: Uint32Array;
};

type Box = { type: string; start: number; end: number };

function boxes(view: DataView, start: number, end: number): Box[] {
  const out: Box[] = [];
  for (let at = start; at + 8 <= end; ) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) size = end - at;
    if (size < header) break;
    const type = String.fromCharCode(...[4, 5, 6, 7].map((i) => view.getUint8(at + i)));
    out.push({ type, start: at + header, end: at + size });
    at += size;
  }
  return out;
}

export function parseMoov(view: DataView, start: number, end: number): Mp4Track[] {
  const child = (b: { start: number; end: number }, ...path: string[]): Box | undefined => {
    let found: Box | undefined = { ...b, type: "" };
    for (const type of path)
      found = found && boxes(view, found.start, found.end).find((c) => c.type === type);
    return found;
  };
  const tracks: Mp4Track[] = [];
  for (const trak of boxes(view, start, end).filter((b) => b.type === "trak")) {
    const stbl = child(trak, "mdia", "minf", "stbl");
    const mdhd = child(trak, "mdia", "mdhd");
    const table = (type: string) => stbl && child(stbl, type);
    const [stsd, stsz, stsc] = [table("stsd"), table("stsz"), table("stsc")];
    const stco = table("stco") ?? table("co64");
    if (!mdhd || !stsd || !stsz || !stsc || !stco) continue;
    const long = view.getUint8(mdhd.start) === 1;
    const timescale = view.getUint32(mdhd.start + (long ? 20 : 12));

    const entry = boxes(view, stsd.start + 8, stsd.end)[0]!;
    let codec: string;
    let description: Uint8Array;
    const bytes = (from: number, to: number) =>
      new Uint8Array(view.buffer.slice(view.byteOffset + from, view.byteOffset + to));
    if (entry.type === "avc1") {
      const avcC = boxes(view, entry.start + 78, entry.end).find((b) => b.type === "avcC")!;
      description = bytes(avcC.start, avcC.end);
      const hex = [1, 2, 3].map((i) => description[i]!.toString(16).padStart(2, "0"));
      codec = `avc1.${hex.join("")}`;
    } else if (entry.type === "mp4a") {
      const esds = boxes(view, entry.start + 28, entry.end).find((b) => b.type === "esds")!;
      description = decoderConfig(bytes(esds.start + 4, esds.end));
      codec = `mp4a.40.${description[0]! >> 3}`;
    } else continue;

    const fixed = view.getUint32(stsz.start + 4);
    const count = view.getUint32(stsz.start + 8);
    const sizes = new Uint32Array(count);
    for (let i = 0; i < count; i++) sizes[i] = fixed || view.getUint32(stsz.start + 12 + i * 4);

    const offsets = new Float64Array(count);
    const wide = stco.type === "co64";
    const chunks = view.getUint32(stco.start + 4);
    const runs = view.getUint32(stsc.start + 4);
    let sample = 0;
    for (let run = 0, chunk = 1; chunk <= chunks; chunk++) {
      while (run + 1 < runs && view.getUint32(stsc.start + 8 + (run + 1) * 12) <= chunk) run++;
      const at = stco.start + 8 + (chunk - 1) * (wide ? 8 : 4);
      let offset = wide ? Number(view.getBigUint64(at)) : view.getUint32(at);
      const perChunk = view.getUint32(stsc.start + 8 + run * 12 + 4);
      for (let i = 0; i < perChunk && sample < count; i++, sample++) {
        offsets[sample] = offset;
        offset += sizes[sample]!;
      }
    }

    const stss = table("stss");
    const keys = new Uint32Array(stss ? view.getUint32(stss.start + 4) : 0);
    for (let i = 0; i < keys.length; i++) keys[i] = view.getUint32(stss!.start + 8 + i * 4) - 1;

    const elst = child(trak, "edts", "elst");
    let mediaStart = 0;
    if (elst && view.getUint32(elst.start + 4) > 0) {
      const at = elst.start + 8;
      mediaStart =
        view.getUint8(elst.start) === 1 ? Number(view.getBigInt64(at + 8)) : view.getInt32(at + 4);
    }
    tracks.push({
      kind: entry.type === "avc1" ? "video" : "audio",
      codec,
      description,
      timescale,
      start: Math.max(0, mediaStart),
      offsets,
      sizes,
      keys,
    });
  }
  return tracks;
}

/** The AudioSpecificConfig inside an esds descriptor. */
function decoderConfig(esds: Uint8Array): Uint8Array {
  let at = 0;
  const descriptor = () => {
    const tag = esds[at++]!;
    let size = 0;
    for (let byte = 0x80; byte & 0x80; ) {
      byte = esds[at++]!;
      size = (size << 7) | (byte & 0x7f);
    }
    return { tag, size };
  };
  descriptor(); // ES descriptor
  at += 3;
  descriptor(); // decoder config
  at += 13;
  const { size } = descriptor(); // decoder specific info
  return esds.slice(at, at + size);
}

const BLOCK = 512 * 1024;
const MAX_BLOCKS = 96;

/** A remote file read in cached blocks. `url` is asked again when a signed link has expired. */
export class RemoteFile {
  private blocks = new Map<number, Promise<ArrayBuffer>>();
  private link: Promise<string> | null = null;

  constructor(private url: (fresh: boolean) => Promise<string>) {}

  private async range(from: number, to: number): Promise<ArrayBuffer> {
    for (let attempt = 0; ; attempt++) {
      this.link ??= this.url(attempt > 0);
      const response = await fetch(await this.link, { headers: { Range: `bytes=${from}-${to}` } });
      if (response.status === 206) return response.arrayBuffer();
      if (response.status === 416) return new ArrayBuffer(0);
      this.link = null;
      if (attempt === 2) throw new Error(`The preview could not be loaded (${response.status}).`);
    }
  }

  private block(index: number): Promise<ArrayBuffer> {
    let found = this.blocks.get(index);
    if (found) this.blocks.delete(index); // re-insert as most recent
    else {
      found = this.range(index * BLOCK, (index + 1) * BLOCK - 1);
      found.catch(() => this.blocks.delete(index));
    }
    this.blocks.set(index, found);
    if (this.blocks.size > MAX_BLOCKS) this.blocks.delete(this.blocks.keys().next().value!);
    return found;
  }

  async read(offset: number, size: number): Promise<Uint8Array> {
    const first = Math.floor(offset / BLOCK);
    const last = Math.floor((offset + size - 1) / BLOCK);
    const parts = await Promise.all(
      Array.from({ length: last - first + 1 }, (_, i) => this.block(first + i)),
    );
    const out = new Uint8Array(size);
    parts.forEach((part, i) => {
      const base = (first + i) * BLOCK;
      const from = Math.max(offset, base);
      const to = Math.min(offset + size, base + part.byteLength);
      if (to > from) out.set(new Uint8Array(part, from - base, to - from), from - offset);
    });
    return out;
  }

  async tracks(): Promise<Mp4Track[]> {
    for (let at = 0; ; ) {
      const head = await this.read(at, 16);
      const view = new DataView(head.buffer);
      let size = view.getUint32(0);
      if (size === 1) size = Number(view.getBigUint64(8));
      if (size < 8) throw new Error("The preview file is damaged.");
      if (String.fromCharCode(...head.slice(4, 8)) === "moov") {
        const moov = await this.read(at, size);
        return parseMoov(new DataView(moov.buffer), 8, size);
      }
      at += size;
    }
  }
}
