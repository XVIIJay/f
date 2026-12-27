import type { Asset, EditOp, Edl, OpChange } from "./edit/model.ts";
import type { Word } from "./edit/words.ts";

export type Probe = {
  width: number;
  height: number;
  rate_num: number;
  rate_den: number;
  duration_frames: number;
  variable_frame_rate: boolean;
  hdr: string | null;
  codec: string;
  audio_tracks: { index: number; title: string; codec: string }[];
};
export type Source = {
  id: string;
  filename: string;
  sizeBytes: number;
  partSize: number;
  status: "uploading" | "processing" | "ready" | "failed";
  error: string | null;
  probe: Probe | null;
};
export type Job = {
  id: string;
  kind: "ingest" | "edit" | "render" | "plan" | "reframe" | "shorts" | "export";
  status: "running" | "succeeded" | "failed";
  stages: Record<string, number>;
  error: string | null;
  edlId: string | null;
  /** What a person should know about a job that succeeded. */
  notes: string[];
  createdAt: string;
};
export type Pacing = "relaxed" | "natural" | "fast";
export type ProjectSummary = { id: string; name: string; createdAt: string };
export type Version = {
  id: string;
  version: number;
  parentId: string | null;
  label: string;
  author: "ai" | "user";
  branch: string;
  rendered: boolean;
  createdAt: string;
};
export type Project = {
  id: string;
  name: string;
  sources: Source[];
  jobs: Job[];
  headEdlId: string | null;
  edls: Version[];
};
export type Check = { name: string; passed: boolean; level: "error" | "warning"; detail: string };
export type Render = {
  id: string;
  status: "running" | "succeeded" | "failed";
  downloadUrl: string | null;
  aspect: string;
  codec: string;
  report: { ok: boolean; expectedSeconds: number; sizeBytes: number; checks: Check[] } | null;
};
export type ProjectExport = {
  id: string;
  downloadUrl: string | null;
  media: boolean;
  report: { sizeBytes: number; checks: Check[] } | null;
};
type Kept = "editable" | "approximated" | "baked" | "left out";
export type Fidelity = {
  name: string;
  count: number;
  premiere: Kept;
  resolve: Kept;
  otio: Kept;
  detail: string;
};
export type Candidate = {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  score: number;
  marks: Record<"hook" | "payoff" | "clarity" | "energy" | "loop", number>;
  reasons: string[];
  weak: string[];
  variants: { name: string; detail: string; seconds: number }[];
};
export type Target = {
  kind: "all" | "ranges";
  ranges: { startTick: number; endTick: number }[];
};
export type Direction = {
  name: string;
  summary: string;
  pace: Pacing | "frantic";
  assumptions: string[];
  kinds: string[];
  aspect: string | null;
  counts: Record<string, number>;
  yours: Record<string, number>;
  notes: string[];
  tracks: string[];
  seconds: number;
  cuts: number;
  kept: number;
  moments: number;
  beats: { title: string; startMs: number; endMs: number; kept: boolean }[];
};
export type Plan = {
  id: string;
  request: string;
  answer: string;
  target: Target;
  note: string | null;
  audience: string;
  platform: string;
  question: string | null;
  notPossible: string[];
  directions: Direction[];
  appliedEdlId: string | null;
  appliedDirection: number | null;
};
export type Alternative = { name: string; detail: string; seconds: number; ops: OpChange[] };
export type EdlView = { id: string; edl: Edl; renders?: Render[]; exports?: ProjectExport[] };
export type Comparison = {
  added: EditOp[];
  removed: EditOp[];
  changed: { before: EditOp; after: EditOp }[];
  secondsBefore: number;
  secondsAfter: number;
};
export type Media = Record<string, { url: string; meta: Record<string, number> }>;
export type Transcript = {
  language: string;
  words: Word[];
  speech: [number, number][];
  speechLevel: number;
};
export type LibraryItem = {
  id: string;
  category: string;
  moods: string[];
  intensity: number;
  bpm: number | null;
  seconds: number;
  builtIn: boolean;
  mark: "favourite" | "banned" | null;
  licence: string;
  licenceUrl: string | null;
  author: string;
  source: string;
  attribution: string;
  asset: Asset;
};
export type Licences = { items: LibraryItem[]; missing: string[]; credits: string };

export async function api<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
): Promise<T> {
  const file = body instanceof Blob;
  const response = await fetch(`/api${path}`, {
    method,
    headers:
      body === undefined
        ? undefined
        : { "content-type": file ? "application/octet-stream" : "application/json" },
    body: body === undefined ? undefined : file ? body : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    throw new Error(
      typeof detail === "string"
        ? detail
        : (detail?.message ?? `Request failed (${response.status})`),
    );
  }
  return data as T;
}

/** 1:02.07 - minutes, seconds, frames. */
export function timecode(frame: number, fps: number): string {
  const whole = Math.round(fps);
  const s = Math.floor(frame / whole);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 60)}:${pad(s % 60)}.${pad(frame % whole)}`;
}

/** Rounds down, as video players do. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(s % 60).padStart(2, "0")}`;
}

export function megabytes(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}
