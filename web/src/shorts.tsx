"use client";

import { useCallback, useEffect, useState } from "react";
import { api, clock, type Candidate, type Job, type Project, type Source } from "./api";
import { Stages, useJob } from "./jobs";
import { openVersion, saved, useEditor } from "./store";

const MARKS: [keyof Candidate["marks"], string][] = [
  ["hook", "First line"], ["payoff", "Ending"], ["clarity", "Makes sense alone"],
  ["energy", "Energy"], ["loop", "Loops well"],
]; // prettier-ignore
const isShort = (branch: string) => branch.startsWith("Short: ");

/** Parts of the recording that could stand alone, and the Shorts made from them. */
export function ShortsPanel(props: {
  project: Project;
  source: Source;
  reload: () => Promise<void>;
  onShow: (frame: number) => void;
}) {
  const { project, source, reload, onShow } = props;
  const { versions, headId } = useEditor();
  const [found, setFound] = useState<Candidate[] | null>(null);
  const [longest, setLongest] = useState(60);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const jobs = project.jobs.filter((j) => j.kind === "shorts");
  const running = jobs.find((j) => j.status === "running");
  const latest = jobs[0];
  const probe = source.probe!;
  const fps = probe.rate_num / probe.rate_den;

  const load = useCallback(async () => {
    try {
      setFound(await api<Candidate[]>(`/projects/${project.id}/shorts`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [project.id]);
  useEffect(() => void load(), [load, latest?.id, latest?.status]);

  const start = async (path: string, body: unknown) => {
    setBusy(true);
    setError("");
    try {
      await saved();
      await api(path, body);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  // The newest version of each branch. The long video is everything that is not a Short.
  const newest = new Map(versions.map((v) => [v.branch, v]));
  const made = [...newest.values()].filter((v) => isShort(v.branch));
  const here = versions.find((v) => v.id === headId);
  // The version this Short was made from, even if newer ones were undone.
  let long = here;
  while (long && isShort(long.branch)) long = versions.find((v) => v.id === long!.parentId);
  const blocked = busy || Boolean(running);

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-2">
      {here && isShort(here.branch) && long && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-bench p-3">
          <p className="min-w-0 truncate">You are editing {here.branch.replace("Short: ", "“")}”</p>
          <button type="button" className="tool shrink-0" onClick={() => openVersion(long.id)}>
            Back to the long video
          </button>
        </div>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void start(`/projects/${project.id}/shorts`, { sourceId: source.id, longest });
        }}
      >
        <button type="submit" className="btn py-2!" disabled={blocked}>
          {found?.length ? "Find again" : "Find Shorts"}
        </button>
        <select
          aria-label="Length"
          value={longest}
          onChange={(e) => setLongest(Number(e.target.value))}
          className="rounded-md border border-line bg-white px-2 py-1.5 text-sm"
        >
          <option value={60}>15 to 60 seconds</option>
          <option value={90}>Up to 90 seconds</option>
          <option value={180}>Up to 3 minutes</option>
        </select>
      </form>
      {running && <Progress key={running.id} job={running} onChange={reload} />}
      {!running && latest?.status === "failed" && (
        <p role="alert" className="text-off">This was not finished: {latest.error}</p>
      )}
      {!running && latest?.status === "succeeded" && latest.notes.length > 0 && (
        <p className="text-sm text-soft">{latest.notes.join(" ")}</p>
      )}
      {error && <p role="alert" className="text-off">{error}</p>}

      {made.length > 0 && (
        <section>
          <h3 className="font-medium">Your Shorts</h3>
          <ul className="mt-1 divide-y divide-line">
            {made.map((v) => (
              <li key={v.branch} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0 truncate">{v.branch.replace("Short: ", "")}</span>
                {v.id === headId ? (
                  <span className="shrink-0 text-sm font-medium text-keep">Open now</span>
                ) : (
                  <button type="button" className="tool shrink-0" onClick={() => openVersion(v.id)}>
                    Open
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {found && found.length > 0 && (
        <section>
          <p className="text-sm text-soft">
            Scores are estimates of how well a part stands alone. They do not predict views.
          </p>
          <ol className="divide-y divide-line">
            {found.map((c) => (
              <li key={c.id} className="space-y-2 py-3">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    className="min-w-0 cursor-pointer text-left"
                    title="Show where it starts"
                    onClick={() => onShow(Math.round((c.startMs / 1000) * fps))}
                  >
                    <span className="block font-medium break-words">{c.title}</span>
                    <span className="text-sm text-soft">
                      {clock(c.startMs / 1000)} to {clock(c.endMs / 1000)}
                    </span>
                  </button>
                  <span className="shrink-0 text-sm" title="An estimate, not a prediction of views">
                    <span className="font-display text-lg font-semibold">{Math.round(c.score * 100)}</span>{" "}
                    <span className="text-soft">est.</span>
                  </span>
                </div>
                <dl className="grid grid-cols-[8.5rem_1fr_2rem] items-center gap-x-3 gap-y-1 text-sm">
                  {MARKS.map(([id, name]) => (
                    <Mark key={id} name={name} value={c.marks[id]} />
                  ))}
                </dl>
                <ul className="text-sm">
                  {c.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                  {c.weak.map((r) => (
                    <li key={r} className="text-off">{r}</li>
                  ))}
                </ul>
                <ul className="space-y-1.5">
                  {c.variants.map((v, i) => (
                    <li key={v.name} className="flex items-center gap-3 text-sm">
                      <button
                        type="button"
                        className="tool shrink-0"
                        disabled={blocked}
                        onClick={() => void start(`/shorts/${c.id}/open`, { variant: i })}
                      >
                        {v.name}, {clock(v.seconds)}
                      </button>
                      <span className="text-soft">{v.detail}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      )}
      {found?.length === 0 && !running && (
        <p className="text-soft">
          Offcut looks for parts that open strongly, make a point and need no explanation. Each one
          becomes its own vertical edit. The long video stays as it is.
        </p>
      )}
    </div>
  );
}

function Mark({ name, value }: { name: string; value: number }) {
  return (
    <>
      <dt className="text-soft">{name}</dt>
      <dd aria-hidden className="h-1.5 overflow-hidden rounded-full bg-line">
        <div className="h-full bg-keep" style={{ width: `${value * 100}%` }} />
      </dd>
      <dd className="text-right">{Math.round(value * 100)}</dd>
    </>
  );
}

function Progress({ job: initial, onChange }: { job: Job; onChange: () => void }) {
  return <Stages job={useJob(initial, onChange)} />;
}
