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
  kind: "ingest" | "edit" | "render";
  status: "running" | "succeeded" | "failed";
  stages: Record<string, number>;
  error: string | null;
  edlId: string | null;
  createdAt: string;
};
export type Pacing = "relaxed" | "natural" | "fast";
export type ProjectSummary = { id: string; name: string; createdAt: string };
export type Project = {
  id: string;
  name: string;
  sources: Source[];
  jobs: Job[];
  edls: { id: string; version: number; createdAt: string; brief: { pacing: Pacing } }[];
};
export type EditOp = {
  id: string;
  type: string;
  startTick: number;
  endTick: number;
  reason: string;
  confidence: number;
};
export type Check = { name: string; passed: boolean; level: "error" | "warning"; detail: string };
export type Edit = {
  id: string;
  edl: {
    version: number;
    ops: EditOp[];
    sources: { frameRate: { num: number; den: number }; durationFrames: number }[];
  };
  renders: {
    id: string;
    status: "running" | "succeeded" | "failed";
    url: string | null;
    downloadUrl: string | null;
    report: { ok: boolean; expectedSeconds: number; sizeBytes: number; checks: Check[] } | null;
  }[];
};
export type Media = Record<string, { url: string; meta: Record<string, number> }>;
export type Transcript = {
  language: string;
  words: { start: number; end: number; text: string; confidence: number }[];
};

export const TICKS = 705_600_000;

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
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
