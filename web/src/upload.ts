import { api, type Job, type Source } from "./api";

export type UploadState = {
  phase: "sending" | "paused" | "finishing" | "done" | "error";
  sentBytes: number;
  error?: string;
};

const PARALLEL = 3;
const ATTEMPTS = 5;

async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Sends a file in parts straight to storage. Parts already in storage are not sent again, so the
 * same class handles a fresh upload, a pause, and a resume after the page was closed. Every part
 * is hashed from disk and the server compares the hashes with what storage received.
 */
export class Upload {
  state: UploadState = { phase: "sending", sentBytes: 0 };
  onDone?: (job: Job) => void;
  private hashes: string[] = [];
  private sent = new Map<number, number>();
  private abort = new AbortController();
  private listeners = new Set<() => void>();

  constructor(
    readonly source: Source,
    private file: File,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  snapshot = () => this.state;

  private set(next: Partial<UploadState>) {
    this.state = { ...this.state, ...next };
    for (const fn of this.listeners) fn();
  }

  pause() {
    this.abort.abort();
    this.set({ phase: "paused" });
  }

  async start() {
    this.abort = new AbortController();
    const { signal } = this.abort;
    this.set({ phase: "sending", error: undefined });
    const { id, partSize } = this.source;
    try {
      const { parts } = await api<{ parts: { number: number; size: number }[] }>(
        `/sources/${id}/parts`,
      );
      this.sent = new Map(parts.map((p) => [p.number, p.size]));
      this.report();

      const count = Math.ceil(this.file.size / partSize);
      let next = 1;
      const run = async () => {
        while (next <= count && !signal.aborted) {
          const number = next++;
          await this.part(number, signal);
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, run));
      if (signal.aborted) return;

      this.set({ phase: "finishing" });
      const job = await api<Job>(`/sources/${id}/complete`, { partSha256: this.hashes });
      this.set({ phase: "done" });
      this.onDone?.(job);
    } catch (error) {
      if (signal.aborted) return;
      this.abort.abort();
      this.set({ phase: "error", error: (error as Error).message });
    }
  }

  private report() {
    let total = 0;
    for (const size of this.sent.values()) total += size;
    this.set({ sentBytes: total });
  }

  private async part(number: number, signal: AbortSignal) {
    const { id, partSize } = this.source;
    const slice = this.file.slice((number - 1) * partSize, number * partSize);
    if (this.hashes[number - 1] && this.sent.get(number) === slice.size) return;
    const data = await slice.arrayBuffer();
    this.hashes[number - 1] = await sha256(data);
    if (this.sent.get(number) === slice.size) return;

    for (let attempt = 1; ; attempt++) {
      try {
        const urls = await api<Record<string, string>>(`/sources/${id}/part-urls`, {
          numbers: [number],
        });
        const response = await fetch(urls[String(number)]!, { method: "PUT", body: data, signal });
        if (!response.ok) throw new Error(`Storage refused part ${number} (${response.status})`);
        this.sent.set(number, slice.size);
        this.report();
        return;
      } catch (error) {
        if (signal.aborted) return;
        if (attempt === ATTEMPTS) {
          throw new Error(
            `The upload stopped: ${(error as Error).message}. Resume to continue from here.`,
          );
        }
        await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
      }
    }
  }
}

/** Uploads keep running while the user moves between pages. */
export const uploads = new Map<string, Upload>();

export function beginUpload(source: Source, file: File): Upload {
  const upload = new Upload(source, file);
  uploads.set(source.id, upload);
  void upload.start();
  return upload;
}
