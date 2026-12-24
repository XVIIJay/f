"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { api, clock, megabytes, type Job, type Pacing, type Project, type Source } from "./api";
import { Editor } from "./editor";
import { openProject, useEditor } from "./store";
import { beginUpload, uploads, type Upload } from "./upload";

const STAGES: Record<string, string> = {
  check: "Checking the upload",
  probe: "Reading the file",
  audio: "Separating the audio",
  listen: "Finding speech and silence",
  transcript: "Writing the transcript",
  proxy: "Making a preview copy",
  cuts: "Choosing the cuts",
  video: "Rendering video",
  mix: "Mixing the sound",
  finish: "Checking the finished video",
};
const ORDER = Object.keys(STAGES);

const TITLES = {
  ingest: "Getting your footage ready",
  edit: "Finding the silence",
  render: "Exporting your video",
};

const PACES: { id: Pacing; name: string; detail: string }[] = [
  { id: "relaxed", name: "Relaxed", detail: "Cuts pauses over 1.2 s" },
  { id: "natural", name: "Natural", detail: "Cuts pauses over 0.7 s" },
  { id: "fast", name: "Fast", detail: "Cuts pauses over 0.4 s" },
];

export function ProjectView({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState("");
  const [proxy, setProxy] = useState(0);
  const openId = useEditor((s) => s.projectId);

  const load = useCallback(async () => {
    try {
      const next = await api<Project>(`/projects/${id}`);
      const editor = useEditor.getState();
      // Another tab, or a finished AI pass, may have moved the project to a different version.
      if (next.headEdlId && !editor.pending) {
        if (editor.projectId !== id || editor.headId !== next.headEdlId) await openProject(next);
        else useEditor.setState({ versions: next.edls });
      }
      setProject(next);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => void load(), [load]);

  if (!project)
    return error ? (
      <div className="flex items-center gap-4">
        <p role="alert" className="text-off">{error}</p>
        <button type="button" className="tool" onClick={() => void load()}>
          Try again
        </button>
      </div>
    ) : (
      <p className="text-soft">Loading project</p>
    );

  const source = project.sources[0];
  const running = project.jobs.filter((j) => j.status === "running");
  const lastEdit = project.jobs.find((j) => j.kind !== "ingest");
  const editing = source?.status === "ready" && project.headEdlId && openId === id;
  const ingesting = running.some((j) => j.kind === "ingest");

  const jobs = running.map((job) => (
    <JobProgress
      key={job.id}
      job={job}
      quiet={job.kind === "ingest" && source?.status === "ready"}
      onProxy={setProxy}
      onChange={load}
    />
  ));
  // A failed refresh must not take the open editor away.
  const stale = error && <Problem title="The project could not be refreshed" detail={error} />;
  const failure = lastEdit?.status === "failed" && (
    <Problem title="The last job did not finish" detail={lastEdit.error} />
  );

  if (editing)
    return (
      <div className="space-y-4">
        {jobs}
        {stale}
        {failure}
        <Editor
          key={project.id}
          project={project}
          source={source}
          proxyProgress={ingesting ? proxy : null}
          reload={load}
        />
      </div>
    );
  return (
    <div className="mx-auto max-w-6xl space-y-8 pt-4">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight break-words">
          {project.name}
        </h1>
        {source && <SourceFacts source={source} />}
      </div>
      {source?.status === "uploading" && <UploadPanel source={source} onDone={load} />}
      {source?.status === "failed" && (
        <Problem title="This file could not be processed" detail={source.error} />
      )}
      {jobs}
      {stale}
      {failure}
      {source?.status === "ready" && !running.some((j) => j.kind !== "ingest") && (
        <EditForm project={project} source={source} onStart={load} />
      )}
    </div>
  );
}

function SourceFacts({ source }: { source: Source }) {
  const p = source.probe;
  const facts = [megabytes(source.sizeBytes)];
  if (p) {
    const rate = p.rate_num / p.rate_den;
    facts.unshift(clock(p.duration_frames / rate), `${p.width} × ${p.height}`);
    facts.push(`${Number(rate.toFixed(2))} fps${p.variable_frame_rate ? " (was variable)" : ""}`);
    if (p.hdr) facts.push(`${p.hdr} HDR, converted to SDR`);
    if (p.audio_tracks.length !== 1)
      facts.push(p.audio_tracks.length ? `${p.audio_tracks.length} audio tracks` : "no audio");
  }
  return (
    <p className="mt-2 flex flex-wrap gap-x-5 text-soft">
      {facts.map((f) => (
        <span key={f}>{f}</span>
      ))}
    </p>
  );
}

function Problem({ title, detail }: { title: string; detail: string | null }) {
  return (
    <div role="alert" className="rounded-xl bg-sheet p-5">
      <p className="font-semibold text-off">{title}</p>
      {detail && <p className="mt-1 break-words">{detail}</p>}
    </div>
  );
}

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(value * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 overflow-hidden rounded-full bg-line"
    >
      <div
        className="h-full bg-keep transition-[width] duration-500 motion-reduce:transition-none"
        style={{ width: `${value * 100}%` }}
      />
    </div>
  );
}

function UploadPanel({ source, onDone }: { source: Source; onDone: () => void }) {
  const [upload, setUpload] = useState<Upload | undefined>(() => uploads.get(source.id));
  const [wrong, setWrong] = useState("");
  useEffect(() => {
    if (upload) upload.onDone = onDone;
    if (upload?.state.phase === "done") onDone();
  }, [upload, onDone]);

  if (upload) return <UploadProgress upload={upload} total={source.sizeBytes} />;
  return (
    <div className="rounded-xl bg-sheet p-6">
      <p className="font-semibold">This upload is not finished</p>
      <p className="mt-1 text-soft">
        Choose {source.filename} again to continue. Parts that already arrived are not sent twice.
      </p>
      <label className="btn mt-4 focus-within:outline-2">
        Choose the file
        <input
          type="file"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (file.size !== source.sizeBytes) {
              setWrong(`${file.name} has a different size, so it is not the same file.`);
              return;
            }
            setUpload(beginUpload(source, file));
          }}
        />
      </label>
      {wrong && <p role="alert" className="mt-3 text-off">{wrong}</p>}
    </div>
  );
}

function UploadProgress({ upload, total }: { upload: Upload; total: number }) {
  const state = useSyncExternalStore(upload.subscribe, upload.snapshot, upload.snapshot);
  const stopped = state.phase === "paused" || state.phase === "error";
  return (
    <div className="rounded-xl bg-sheet p-6">
      <div className="mb-3 flex items-center justify-between gap-4">
        <p>
          <span className="font-semibold">
            {state.phase === "paused" ? "Upload paused" : "Uploading"}
          </span>{" "}
          <span className="text-soft">
            {megabytes(state.sentBytes)} of {megabytes(total)}
          </span>
        </p>
        {(stopped || state.phase === "sending") && (
          <button
            type="button"
            className="btn-plain"
            onClick={() => (stopped ? void upload.start() : upload.pause())}
          >
            {stopped ? "Resume" : "Pause"}
          </button>
        )}
      </div>
      <Bar value={state.sentBytes / total} label="Upload" />
      {state.error && <p role="alert" className="mt-3 text-off">{state.error}</p>}
    </div>
  );
}

function JobProgress(props: {
  job: Job;
  /** The footage is usable already, so only the editor's preview area mentions this job. */
  quiet: boolean;
  onProxy: (fraction: number) => void;
  onChange: () => void;
}) {
  const { job: initial, quiet, onProxy, onChange } = props;
  const [job, setJob] = useState(initial);
  const analysed = job.stages.transcript === 1;
  useEffect(() => {
    // EventSource reconnects by itself, and every event carries the full state.
    const events = new EventSource(`/api/jobs/${initial.id}/events`);
    events.onmessage = (e) => {
      const next = JSON.parse(e.data as string) as Job;
      setJob(next);
      if (next.status !== "running") {
        events.close();
        onChange();
      }
    };
    return () => events.close();
  }, [initial.id, onChange]);
  // The file becomes editable before the preview copy is finished.
  useEffect(() => {
    if (!analysed) return;
    const timer = setTimeout(onChange, 1000);
    return () => clearTimeout(timer);
  }, [analysed, onChange]);

  const proxy = job.kind === "ingest" ? (job.stages.proxy ?? 0) : null;
  useEffect(() => {
    if (proxy !== null) onProxy(proxy);
  }, [proxy, onProxy]);

  const names = ORDER.filter((n) => n in job.stages);
  if (quiet) return null;
  return (
    <section className="rounded-xl bg-sheet p-6" aria-live="polite">
      <h2 className="font-display text-xl font-semibold">
        {TITLES[job.kind]}
      </h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {names.map((n) => {
          const value = job.stages[n] ?? 0;
          return (
            <li key={n}>
              <div className="mb-1.5 flex justify-between gap-3 text-sm">
                <span className={value < 1 ? "font-medium" : "text-soft"}>{STAGES[n]}</span>
                <span className="text-soft">
                  {value >= 1 ? "Done" : `${Math.floor(value * 100)}%`}
                </span>
              </div>
              <Bar value={value} label={STAGES[n]!} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function EditForm(props: {
  project: Project;
  source: Source;
  onStart: () => void;
}) {
  const [pacing, setPacing] = useState<Pacing>("natural");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/projects/${props.project.id}/edits`, { sourceId: props.source.id, pacing });
      props.onStart();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-xl bg-sheet p-6">
      <fieldset>
        <legend className="font-display text-xl font-semibold">
          How tight should the edit be?
        </legend>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {PACES.map((p) => (
            <label
              key={p.id}
              className="cursor-pointer rounded-lg border border-line p-4 has-checked:border-keep has-checked:ring-1 has-checked:ring-keep has-focus-visible:outline-2"
            >
              <input
                type="radio"
                name="pacing"
                value={p.id}
                checked={pacing === p.id}
                onChange={() => setPacing(p.id)}
                className="sr-only"
              />
              <span className="block font-semibold">{p.name}</span>
              <span className="text-sm text-soft">{p.detail}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <button type="submit" disabled={busy} className="btn mt-5">
        Remove silence
      </button>
      {error && <p role="alert" className="mt-3 text-off">{error}</p>}
    </form>
  );
}
