// Editor state. Changes show at once and are saved in order, each as a new version.

import { create } from "zustand";
import { api, type EdlView, type Project, type Version } from "./api";
import {
  changesBetween,
  framesPerSecond,
  removedSpans,
  ticksPerFrame,
  type Edl,
  type Marker,
  type Span,
} from "./edit/model.ts";
import type { PlayerState } from "./player/player.ts";

export type Change = {
  ops?: Edl["ops"];
  markers?: Marker[];
  splits?: number[];
  mutedAudioTracks?: number[];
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
  range: { in: number | null; out: number | null };
  showRemoved: boolean;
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
  playhead: { frame: 0, rate: 0, waiting: false },
  selection: null,
  range: { in: null, out: null },
  showRemoved: false,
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
  set({
    projectId: project.id,
    edl: view.edl,
    headId: view.id,
    versions: project.edls,
    pending: 0,
    draft: null,
    selection: null,
    ...(same
      ? {}
      : {
          redo: [],
          error: "",
          range: { in: null, out: null },
          playhead: { frame: 0, rate: 0, waiting: false },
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
  if (!ops.length && !change.markers && !change.splits && !change.mutedAudioTracks) {
    set({ draft: null });
    return;
  }
  set({ edl: { ...before, ...change }, draft: null, redo: [], error: "" });
  const { markers, splits, mutedAudioTracks } = change;
  void enqueue(async () => {
    const parentId = get().headId;
    const view = await api<EdlView>(
      `/edls/${parentId}/ops`,
      { label, ops, markers, splits, mutedAudioTracks },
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

export function undo() {
  void enqueue(async () => {
    const { headId, versions, redo } = get();
    const parent = versions.find((v) => v.id === headId)?.parentId;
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
    set({ redo: [] });
  });
}

export function startBranch(fromId: string, name: string) {
  void enqueue(async () => {
    await api<EdlView>(`/edls/${fromId}/branch`, { name });
    await openProject(await api<Project>(`/projects/${get().projectId}`));
    set({ redo: [] });
  });
}
