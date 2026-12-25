// Editor state. Changes show at once and are saved in order, each as a new version.

import { create } from "zustand";
import { api, type EdlView, type Project, type Version } from "./api";
import {
  changesBetween,
  framesPerSecond,
  removedSpans,
  ticksPerFrame,
  type Aspect,
  type Asset,
  type CaptionStyle,
  type EditOp,
  type Edl,
  type Levels,
  type Marker,
  type Span,
} from "./edit/model.ts";
import { newOp } from "./edit/kinds.ts";
import type { PlayerState } from "./player/player.ts";

export type Change = {
  ops?: Edl["ops"];
  markers?: Marker[];
  splits?: number[];
  mutedAudioTracks?: number[];
  captionStyle?: CaptionStyle;
  levels?: Levels;
  aspect?: Aspect;
  opening?: Edl["opening"];
  /** Library files that new ops use. The server looks them up itself. */
  assets?: Asset[];
};
export type Selection = { start: number; end: number; kept: boolean };

type Editor = {
  projectId: string;
  edl: Edl;
  headId: string;
  versions: Version[];
  redo: string[];
  pending: number;
  error: string;
  /** A trim or slip in progress; shown but not saved. */
  draft: Edl | null;
  playhead: PlayerState;
  selection: Selection | null;
  /** The zoom, sound or other op that is open, and what a click on the preview is for. */
  openOp: string | null;
  picking: ((x: number, y: number) => void) | null;
  range: { in: number | null; out: number | null };
  showRemoved: boolean;
  /** Counts the versions that were opened, so the picture can go to a place that is in them. */
  opened: number;
  original: boolean;
};

export const useEditor = create<Editor>(() => ({
  projectId: "",
  edl: { version: 0, sources: [], ops: [] },
  headId: "",
  versions: [],
  redo: [],
  pending: 0,
  error: "",
  draft: null,
  playhead: { frame: 0, out: 0, rate: 0, waiting: false },
  selection: null,
  openOp: null,
  picking: null,
  range: { in: null, out: null },
  showRemoved: false,
  opened: 0,
  original: false,
}));

const get = useEditor.getState;
const set = useEditor.setState;
let queue: Promise<void> = Promise.resolve();
let epoch = 0;

export function geometry(edl: Edl) {
  const tpf = ticksPerFrame(edl);
  return {
    tpf,
    fps: framesPerSecond(edl),
    total: edl.sources[0]!.durationFrames,
    removed: removedSpans(edl.ops, tpf) as Span[],
  };
}

/** Load the project's open version. Drops anything not saved yet. */
export async function openProject(project: Project) {
  const mine = ++epoch;
  if (!project.headEdlId) return;
  const view = await api<EdlView>(`/edls/${project.headEdlId}`);
  if (mine !== epoch) return;
  const same = get().projectId === project.id;
  if (get().headId !== view.id) set({ redo: [] });
  set({
    projectId: project.id,
    edl: view.edl,
    headId: view.id,
    opened: get().opened + 1,
    versions: project.edls,
    pending: 0,
    draft: null,
    selection: null,
    picking: null,
    ...(same
      ? {}
      : {
          redo: [],
          openOp: null,
          error: "",
          range: { in: null, out: null },
          playhead: { frame: 0, out: 0, rate: 0, waiting: false },
          original: false,
        }),
  });
}

function enqueue(job: () => Promise<void>): Promise<void> {
  const mine = epoch;
  set({ pending: get().pending + 1 });
  queue = queue.then(async () => {
    if (mine !== epoch) return;
    try {
      await job();
      if (mine === epoch) set({ pending: get().pending - 1 });
    } catch (error) {
      if (mine !== epoch) return;
      const message = `Your last change was not saved: ${(error as Error).message}`;
      try {
        await openProject(await api<Project>(`/projects/${get().projectId}`));
      } catch {
        epoch++;
        set({ pending: 0 });
      }
      set({ error: message });
    }
  });
  return queue;
}

/** Resolves when everything done so far is saved. */
export const saved = () => queue;

export function commit(label: string, change: Change) {
  const before = get().edl;
  const ops = changesBetween(before.ops, change.ops ?? before.ops);
  const { markers, splits, mutedAudioTracks, captionStyle, levels, aspect, opening } = change;
  if (!ops.length && Object.keys(change).every((k) => k === "ops" || k === "assets")) {
    set({ draft: null });
    return;
  }
  set({ edl: { ...before, ...change }, draft: null, redo: [], error: "" });
  void enqueue(async () => {
    const parentId = get().headId;
    const view = await api<EdlView>(
      `/edls/${parentId}/ops`,
      {
        label, ops, markers, splits, mutedAudioTracks, captionStyle, levels, aspect,
        opening: opening === null ? "none" : opening,
      }, // prettier-ignore
      "PATCH",
    );
    const parent = get().versions.find((v) => v.id === parentId);
    set({
      headId: view.id,
      versions: [
        ...get().versions,
        {
          id: view.id,
          version: view.edl.version,
          parentId,
          label,
          author: "user",
          branch: parent?.branch ?? "Main",
          rendered: false,
          createdAt: new Date().toISOString(),
        },
      ],
    });
    // The server decides locks and authorship. Later unsaved changes build on our own copy.
    if (get().pending === 1) set({ edl: view.edl });
  });
}

async function moveHead(edlId: string) {
  await api(`/projects/${get().projectId}/head`, { edlId });
  const view = await api<EdlView>(`/edls/${edlId}`);
  set({ headId: edlId, edl: view.edl, draft: null, selection: null });
}

/** The version before this one. The start of a branch is not a change that can be undone. */
export function previous(versions: Version[], headId: string): string | null {
  const now = versions.find((v) => v.id === headId);
  const parent = versions.find((v) => v.id === now?.parentId);
  return parent && parent.branch === now!.branch ? parent.id : null;
}

export function undo() {
  void enqueue(async () => {
    const { headId, versions, redo } = get();
    const parent = previous(versions, headId);
    if (!parent) return;
    await moveHead(parent);
    set({ redo: [...redo, headId] });
  });
}

export function redo() {
  void enqueue(async () => {
    const next = get().redo.at(-1);
    if (!next) return;
    await moveHead(next);
    set({ redo: get().redo.slice(0, -1) });
  });
}

export function openVersion(id: string) {
  void enqueue(async () => {
    await moveHead(id);
    set({ redo: [], opened: get().opened + 1 });
  });
}

export function startBranch(fromId: string, name: string) {
  void enqueue(async () => {
    await api<EdlView>(`/edls/${fromId}/branch`, { name });
    await openProject(await api<Project>(`/projects/${get().projectId}`));
    set({ redo: [] });
  });
}

// --- one op at a time -----------------------------------------------------------------------

export function putOp(label: string, op: EditOp) {
  const { ops } = get().edl;
  commit(label, { ops: ops.map((o) => (o.id === op.id ? op : o)) });
}

/** Show a change without saving it, while something is being dragged. */
export function previewOp(op: EditOp) {
  const { edl } = get();
  set({ draft: { ...edl, ops: edl.ops.map((o) => (o.id === op.id ? op : o)) } });
}

export function addOp(
  label: string,
  type: string,
  [a, b]: Span,
  params: Record<string, unknown>,
  asset?: Asset,
) {
  const { edl } = get();
  const op = newOp(edl, type, a, b, ticksPerFrame(edl), params);
  const assets = edl.assets ?? [];
  commit(label, {
    ops: [...edl.ops, op],
    ...(asset && !assets.some((x) => x.id === asset.id) && { assets: [...assets, asset] }),
  });
  set({ openOp: op.id, selection: null });
}

/** What Offcut made is switched off, so its reason stays visible. What you made is deleted. */
export function removeOps(label: string, gone: EditOp[]) {
  const ids = new Set(gone.map((o) => o.id));
  commit(label, {
    ops: get().edl.ops.flatMap((o) =>
      !ids.has(o.id) ? [o] : o.createdBy === "ai" ? [{ ...o, enabled: false }] : [],
    ),
  });
}
