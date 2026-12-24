"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, clock, megabytes, TICKS, type Edit, type Media, type Transcript } from "./api";

type Cut = { id: string; start: number; end: number; reason: string };

export function Result(props: { edlId: string; sourceId: string; previewPending: boolean }) {
  const { edlId, sourceId, previewPending } = props;
  const [edit, setEdit] = useState<Edit | null>(null);
  const [media, setMedia] = useState<Media>({});
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [view, setView] = useState<"edited" | "original">("edited");
  const [error, setError] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const target = useRef<number | null>(null);

  useEffect(() => {
    api<Edit>(`/edls/${edlId}`).then(setEdit, (e: Error) => setError(e.message));
    api<Transcript>(`/sources/${sourceId}/transcript`).then(setTranscript, () => undefined);
  }, [edlId, sourceId]);
  useEffect(() => {
    if (previewPending) return;
    api<Media>(`/sources/${sourceId}/media`).then(setMedia, () => undefined);
  }, [sourceId, previewPending]);

  const cuts = useMemo<Cut[]>(
    () =>
      (edit?.edl.ops ?? [])
        .filter((o) => o.type === "cut")
        .map((o) => ({
          id: o.id,
          start: o.startTick / TICKS,
          end: o.endTick / TICKS,
          reason: o.reason,
        }))
        .sort((a, b) => a.start - b.start),
    [edit],
  );

  if (error) return <p role="alert" className="text-off">{error}</p>;
  const source = edit?.edl.sources[0];
  const render = edit?.renders.find((r) => r.status === "succeeded");
  if (!edit || !source || !render?.report) return <p className="text-soft">Loading the edit</p>;

  const before = (source.durationFrames * source.frameRate.den) / source.frameRate.num;
  const after = render.report.expectedSeconds;
  const proxy = media.proxy?.url;

  // Cuts only exist on the original timeline, so inspecting one plays the original around it.
  function inspect(seconds: number, id: string | null = null) {
    if (!proxy) return;
    setActive(id);
    const el = video.current;
    if (view === "original" && el) {
      el.currentTime = seconds;
      void el.play().catch(() => undefined);
    } else {
      target.current = seconds;
      setView("original");
    }
  }

  return (
    <section className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h2 className="font-display text-3xl font-bold tracking-tight">
            {clock(before)} is now {clock(after)}
          </h2>
          <p className="mt-1 text-soft">
            {cuts.length === 0
              ? "No silent passages were long enough to cut at this pace."
              : `${cuts.length} ${cuts.length === 1 ? "cut" : "cuts"} removed ${clock(Math.floor(before) - Math.floor(after))} of silence.`}
          </p>
        </div>
        {render.downloadUrl && (
          <a className="btn" href={render.downloadUrl}>
            Download MP4 ({megabytes(render.report.sizeBytes)})
          </a>
        )}
      </div>

      <Strip cuts={cuts} duration={before} active={active} onPick={inspect} />

      <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
        <div>
          <div className="mb-3 flex gap-2" role="group" aria-label="Which video to play">
            {(["edited", "original"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                disabled={v === "original" && !proxy}
                onClick={() => {
                  setActive(null);
                  setView(v);
                }}
                className="cursor-pointer rounded-md border border-line px-3 py-1.5 disabled:cursor-default disabled:opacity-50 aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
              >
                {v === "edited" ? "Edited" : "Original"}
              </button>
            ))}
            {previewPending && (
              <span className="self-center text-sm text-soft">
                The original plays here once its preview copy is ready.
              </span>
            )}
          </div>
          <video
            key={view}
            ref={video}
            controls
            playsInline
            preload="metadata"
            src={(view === "edited" ? render.url : proxy) ?? undefined}
            onLoadedMetadata={(e) => {
              if (target.current === null) return;
              e.currentTarget.currentTime = target.current;
              target.current = null;
              void e.currentTarget.play().catch(() => undefined);
            }}
            className="aspect-video w-full rounded-lg bg-ink"
          />
          <Checks report={render.report} />
        </div>

        <div>
          <h3 className="font-display text-xl font-semibold">What was cut, and why</h3>
          <ol className="mt-3 max-h-112 divide-y divide-line overflow-y-auto border-y border-line">
            {cuts.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={!proxy}
                  onClick={() => inspect(Math.max(0, c.start - 1.5), c.id)}
                  aria-current={active === c.id}
                  className="grid w-full cursor-pointer grid-cols-[4rem_1fr] gap-3 px-2 py-2.5 text-left hover:bg-sheet disabled:cursor-default aria-[current=true]:bg-sheet"
                >
                  <span className="font-medium">{clock(c.start)}</span>
                  <span className="text-soft">{c.reason}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {transcript && transcript.words.length > 0 && (
        <Words transcript={transcript} onPick={inspect} />
      )}
    </section>
  );
}

/** Kept footage stays on the upper rail; the pieces that were cut drop out below it. */
function Strip(props: {
  cuts: Cut[];
  duration: number;
  active: string | null;
  onPick: (seconds: number, id: string) => void;
}) {
  const { cuts, duration, active } = props;
  const pct = (s: number) => `${(s / duration) * 100}%`;
  return (
    <figure>
      <div className="relative h-24" aria-hidden="true">
        <div className="absolute inset-x-0 top-0 h-12 rounded-sm bg-keep" />
        {cuts.map((c) => (
          <div key={c.id}>
            <div
              className="absolute top-0 h-12 bg-bench"
              style={{ left: pct(c.start), width: pct(c.end - c.start), minWidth: 1 }}
            />
            <button
              type="button"
              tabIndex={-1}
              title={`${clock(c.start)}: ${c.reason}`}
              onClick={() => props.onPick(Math.max(0, c.start - 1.5), c.id)}
              className={`absolute h-8 cursor-pointer hover:top-12 hover:h-12 ${active === c.id ? "top-12 h-12 bg-ink" : "top-14 bg-off"}`}
              style={{ left: pct(c.start), width: pct(c.end - c.start), minWidth: 2 }}
            />
          </div>
        ))}
      </div>
      <figcaption className="mt-2 flex justify-between text-sm text-soft">
        <span>0:00</span>
        <span>
          <span className="font-medium text-keep">Kept</span> above,{" "}
          <span className="font-medium text-off">removed</span> below
        </span>
        <span>{clock(duration)}</span>
      </figcaption>
    </figure>
  );
}

function Checks({ report }: { report: NonNullable<Edit["renders"][number]["report"]> }) {
  const warnings = report.checks.filter((c) => !c.passed);
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-soft">
        {warnings.length
          ? `Checked after rendering: ${warnings.map((w) => `${w.name} (${w.detail})`).join(", ")}`
          : `All ${report.checks.length} checks passed after rendering`}
      </summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
        {report.checks.map((c) => (
          <div key={c.name} className="contents">
            <dt className="first-letter:uppercase">{c.name}</dt>
            <dd className={c.passed ? "text-soft" : "text-off"}>{c.detail}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function Words(props: { transcript: Transcript; onPick: (seconds: number) => void }) {
  // Break after a sentence once a paragraph is long enough, so an hour of speech stays readable.
  const paragraphs = useMemo(() => {
    const out: Transcript["words"][] = [[]];
    for (const w of props.transcript.words) {
      const now = out[out.length - 1]!;
      if (now.length > 60 && /[.?!]$/.test(now[now.length - 1]!.text)) out.push([w]);
      else now.push(w);
    }
    return out;
  }, [props.transcript]);
  return (
    <details>
      <summary className="cursor-pointer font-display text-xl font-semibold">
        Transcript, {props.transcript.words.length.toLocaleString()} words
      </summary>
      <div className="mt-4 space-y-4">
        {paragraphs.map((words) => (
          <div key={words[0]!.start} className="grid grid-cols-[4rem_1fr] gap-3">
            <button
              type="button"
              onClick={() => props.onPick(words[0]!.start)}
              className="cursor-pointer self-start text-left text-sm font-medium text-keep underline-offset-2 hover:underline"
            >
              {clock(words[0]!.start)}
            </button>
            <p className="max-w-prose leading-relaxed">{words.map((w) => w.text).join(" ")}</p>
          </div>
        ))}
      </div>
    </details>
  );
}
