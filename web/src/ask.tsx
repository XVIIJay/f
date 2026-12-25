"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, clock, type Job, type Plan, type Project, type Source, type Target } from "./api";
import { Stages, useJob } from "./jobs";
import { kindOf } from "./edit/kinds.ts";
import { geometry, saved, useEditor } from "./store";

type Request = {
  request: string;
  target?: Target;
  directions?: 1 | 3;
  parentId?: string;
  parentDirection?: number;
  avoid?: boolean;
  answer?: string;
  mode?: string;
};

const ALL: Target = { kind: "all", ranges: [] };
const EXAMPLES = [
  "Keep the best 60 seconds",
  "Make it faster and drop the small talk",
  "Remove the parts where nothing happens",
  "Energetic, with captions, zooms and music",
  "Make it vertical for TikTok",
];
const MODES: Record<string, string> = {
  all: "Everything", cut: "Cuts", zooms: "Zooms", captions: "Captions", sounds: "Sounds",
  music: "Music", effects: "Effects", reframe: "Framing",
}; // prettier-ignore
const PACE = { relaxed: "relaxed", natural: "natural", fast: "fast", frantic: "very fast" };

/** The conversation about an edit: requests, plans, and what was done with them. */
export function AskPanel(props: {
  project: Project;
  source: Source;
  reload: () => Promise<void>;
  onShow?: (frame: number) => void;
}) {
  const { project, source, reload, onShow } = props;
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState<{ plan: Plan; direction: number } | null>(null);
  const [studio, setStudio] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const planJobs = project.jobs.filter((j) => j.kind === "plan");
  const running = planJobs.find((j) => j.status === "running");
  const latest = planJobs[0];

  const load = useCallback(async () => {
    try {
      setPlans(await api<Plan[]>(`/projects/${project.id}/plans`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [project.id]);
  useEffect(() => void load(), [load, latest?.id, latest?.status]);

  // Show the newest plan from its first line, or the progress of the next one.
  const count = plans?.length ?? 0;
  useEffect(() => {
    const box = list.current;
    const newest = box?.lastElementChild;
    if (box && newest)
      box.scrollTop += newest.getBoundingClientRect().top - box.getBoundingClientRect().top;
  }, [count, running?.id]);

  const ask = async (r: Request) => {
    setBusy(true);
    setError("");
    try {
      await saved();
      await api(`/projects/${project.id}/plan`, { sourceId: source.id, studio, ...r });
      setChanging(null);
      await reload();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const run = async (plan: Plan, direction: number, kinds: string[]) => {
    setBusy(true);
    setError("");
    try {
      await saved();
      await api(`/plans/${plan.id}/run`, { direction, kinds });
      await reload();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const blocked = busy || Boolean(running);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={list} className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-2" aria-live="polite">
        {plans?.length === 0 && !running && (
          <div>
            <p className="text-soft">
              Say what this video should become. You see a plan first; nothing changes until you run
              it.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {EXAMPLES.map((text) => (
                <button
                  key={text}
                  type="button"
                  className="tool"
                  disabled={blocked}
                  onClick={() => void ask({ request: text })}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
        )}
        {plans?.map((plan, i) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            last={i === plans.length - 1}
            blocked={blocked}
            source={source}
            version={project.edls.find((v) => v.id === plan.appliedEdlId)?.version}
            onShow={onShow}
            onRun={(d, kinds) => void run(plan, d, kinds)}
            onChange={(direction) => {
              setChanging({ plan, direction });
              input.current?.focus();
            }}
            onAsk={(r) =>
              void ask({ request: plan.request, target: plan.target, parentId: plan.id, ...r })
            }
          />
        ))}
        {running && <PlanProgress key={running.id} job={running} onChange={reload} />}
        {!running && latest?.status === "failed" && (
          <p role="alert" className="text-off">
            The plan was not finished: {latest.error}
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-off">
          {error}
        </p>
      )}
      <Composer
        input={input}
        blocked={blocked}
        changing={changing}
        onForget={() => setChanging(null)}
        studio={studio}
        onStudio={setStudio}
        onAsk={(r) =>
          ask(
            changing
              ? {
                  ...r,
                  parentId: changing.plan.id,
                  parentDirection: changing.direction,
                  target: r.target?.kind === "ranges" ? r.target : changing.plan.target,
                }
              : r,
          )
        }
      />
    </div>
  );
}

function PlanProgress({ job: initial, onChange }: { job: Job; onChange: () => void }) {
  const job = useJob(initial, onChange);
  return (
    <div>
      <p className="font-medium">Planning</p>
      <Stages job={job} />
    </div>
  );
}

// --- a plan ---------------------------------------------------------------------------------

function PlanCard(props: {
  plan: Plan;
  last: boolean;
  blocked: boolean;
  source: Source;
  version: number | undefined;
  onShow?: (frame: number) => void;
  onRun: (direction: number, kinds: string[]) => void;
  onChange: (direction: number) => void;
  onAsk: (r: Partial<Request>) => void;
}) {
  const { plan, last, blocked, source, version, onShow, onRun, onChange, onAsk } = props;
  const [open, setOpen] = useState(plan.appliedDirection ?? 0);
  const [answer, setAnswer] = useState("");
  const [without, setWithout] = useState<string[]>([]);
  const d = plan.directions[open]!;
  const wanted = d.kinds.filter((k) => !without.includes(k));
  const probe = source.probe!;
  const fps = probe.rate_num / probe.rate_den;
  const from = probe.duration_frames / fps;
  const applied = version !== undefined && plan.appliedDirection === open;
  const place = plan.target.ranges
    .map((r) => `${clock(r.startTick / 705_600_000)} to ${clock(r.endTick / 705_600_000)}`)
    .join(", ");

  return (
    <article className="border-t border-line pt-4 first:border-0 first:pt-0">
      <p className="font-medium break-words">{plan.request}</p>
      {plan.answer && <p className="text-sm text-soft">{plan.answer}</p>}
      {place && <p className="text-sm text-soft">Only {place}</p>}

      {plan.directions.length > 1 && (
        <div role="tablist" aria-label="Directions" className="mt-3 flex flex-wrap gap-2">
          {plan.directions.map((x, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === open}
              aria-pressed={i === open}
              className="tool"
              onClick={() => setOpen(i)}
            >
              {x.name}, {clock(x.seconds)}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 rounded-lg border border-line bg-white p-4">
        <p className="font-display text-lg font-semibold">
          {clock(from)} becomes {clock(d.seconds)}
        </p>
        <p className="mt-1 break-words">{d.summary}</p>
        {d.beats.length > 0 && (
          <ol className="mt-3 space-y-1">
            {d.beats.map((b, i) => (
              <li key={i} className={b.kept ? "" : "text-soft line-through"}>
                <button
                  type="button"
                  disabled={!onShow}
                  onClick={() => onShow?.(Math.round((b.startMs / 1000) * fps))}
                  className="grid w-full cursor-pointer grid-cols-[3.5rem_1fr] text-left disabled:cursor-default"
                >
                  <span className="text-soft">{clock(b.startMs / 1000)}</span>
                  <span className="break-words">{b.title}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {d.kinds.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="What to change">
            {d.kinds.map((k) => (
              <button
                key={k}
                type="button"
                className="tool px-2! py-1!"
                aria-pressed={wanted.includes(k)}
                disabled={applied}
                title={wanted.includes(k) ? "Leave this out" : "Include this"}
                onClick={() =>
                  setWithout(wanted.includes(k) ? [...without, k] : without.filter((x) => x !== k))
                }
              >
                {MODES[k]} {k === "cut" ? d.cuts : (d.counts[k] ?? 0)}
              </button>
            ))}
          </div>
        )}
        <dl className="mt-3 grid grid-cols-[6rem_1fr] gap-y-1 text-sm">
          <dt className="text-soft">Cuts</dt>
          <dd>
            {d.cuts}, {PACE[d.pace]} pace
            {plan.target.kind === "all" && `, keeps ${d.kept} of ${d.moments} moments`}
          </dd>
          {d.aspect && wanted.includes("reframe") && (
            <>
              <dt className="text-soft">Shape</dt>
              <dd>{d.aspect === "source" ? "As recorded" : d.aspect}</dd>
            </>
          )}
          {plan.audience && (
            <>
              <dt className="text-soft">Audience</dt>
              <dd>{[plan.audience, plan.platform].filter(Boolean).join(", ")}</dd>
            </>
          )}
          {d.tracks.length > 0 && wanted.includes("music") && (
            <>
              <dt className="text-soft">Music</dt>
              <dd>{d.tracks.join(", ")}</dd>
            </>
          )}
          {d.notes.length > 0 && (
            <>
              <dt className="text-soft">Notes</dt>
              <dd>{d.notes.join(" ")}</dd>
            </>
          )}
          {d.assumptions.length > 0 && (
            <>
              <dt className="text-soft">Assumed</dt>
              <dd>{d.assumptions.join(" ")}</dd>
            </>
          )}
          {plan.notPossible.length > 0 && (
            <>
              <dt className="text-soft">Left out</dt>
              <dd>{plan.notPossible.join(" ")}</dd>
            </>
          )}
        </dl>
        {plan.note && <p className="mt-3 text-sm text-off">{plan.note}</p>}

        {plan.question && last && (
          <form
            className="mt-3 border-t border-line pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (answer.trim()) onAsk({ answer: answer.trim(), parentDirection: open });
            }}
          >
            <label className="block text-sm font-medium">
              {plan.question}
              <input
                value={answer}
                maxLength={500}
                onChange={(e) => setAnswer(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-line px-2 py-1.5 font-normal"
              />
            </label>
            <button type="submit" className="tool mt-2" disabled={blocked || !answer.trim()}>
              Answer and plan again
            </button>
          </form>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {applied ? (
            <span className="text-sm font-medium text-keep">Done, version {version}</span>
          ) : (
            <button
              type="button"
              className="btn py-2!"
              disabled={blocked || !wanted.length}
              onClick={() => onRun(open, wanted)}
            >
              Run
            </button>
          )}
          <button type="button" className="tool" disabled={blocked} onClick={() => onChange(open)}>
            Change
          </button>
          {last && plan.target.kind === "all" && plan.directions.length === 1 && (
            <button
              type="button"
              className="tool"
              disabled={blocked}
              onClick={() => onAsk({ directions: 3 })}
            >
              Give me 3 directions
            </button>
          )}
          {last && (
            <button
              type="button"
              className="tool"
              disabled={blocked}
              onClick={() => onAsk({ avoid: true, parentDirection: open })}
            >
              Try something else
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

// --- writing or speaking a request ----------------------------------------------------------

/** What the timeline selection means for a request. */
function useChosen(): { target: Target; text: string } | null {
  const edl = useEditor((s) => s.edl);
  const selection = useEditor((s) => s.selection);
  const range = useEditor((s) => s.range);
  const openOp = useEditor((s) => s.openOp);
  const op = edl.ops.find((o) => o.id === openOp);
  if (!edl.sources.length) return null;
  const { tpf, fps, total } = geometry(edl);
  const marked = range.in !== null || range.out !== null;
  const span = marked
    ? [range.in ?? 0, range.out ?? total]
    : selection
      ? [selection.start, selection.end]
      : op && [op.startTick / tpf, op.endTick / tpf];
  if (!span) return null;
  const [a, b] = span as [number, number];
  const name = marked
    ? "marked range"
    : !selection
      ? `selected ${kindOf(op!.type).one}`
      : selection.kept
        ? "selected clip"
        : "selected cut";
  return {
    target: { kind: "ranges", ranges: [{ startTick: a * tpf, endTick: b * tpf }] },
    text: `the ${name}, ${clock(a / fps)} to ${clock(b / fps)}`,
  };
}

function Composer(props: {
  input: React.RefObject<HTMLTextAreaElement | null>;
  blocked: boolean;
  changing: { plan: Plan; direction: number } | null;
  onForget: () => void;
  studio: boolean;
  onStudio: (on: boolean) => void;
  onAsk: (r: Request) => Promise<boolean>;
}) {
  const { input, blocked, changing, onForget, studio, onStudio, onAsk } = props;
  const [text, setText] = useState("");
  const [whole, setWhole] = useState(false);
  const [mode, setMode] = useState("all");
  const chosen = useChosen();
  const scoped = chosen && !whole;

  const send = async (directions: 1 | 3) => {
    if (!text.trim() || blocked) return;
    const target = scoped ? chosen.target : ALL;
    if (await onAsk({ request: text.trim(), target, directions, mode })) setText("");
  };

  return (
    <form
      className="mt-3 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send(1);
      }}
    >
      {changing && (
        <p className="mb-2 flex items-center justify-between gap-3 text-sm">
          <span className="truncate">Changing: {changing.plan.request}</span>
          <button type="button" className="tool" onClick={onForget}>
            Start fresh
          </button>
        </p>
      )}
      {chosen && (
        <label className="mb-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!whole}
            onChange={(e) => setWhole(!e.target.checked)}
            className="accent-keep"
          />
          Only change {chosen.text}
        </label>
      )}
      <textarea
        ref={input}
        rows={2}
        maxLength={2000}
        value={text}
        aria-label="What should change?"
        placeholder={changing ? "What should be different?" : "What should change?"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send(1);
          }
        }}
        className="w-full resize-none rounded-md border border-line bg-white px-3 py-2"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="submit" className="btn py-2!" disabled={blocked || !text.trim()}>
          Plan
        </button>
        {!scoped && (
          <button
            type="button"
            className="tool"
            disabled={blocked || !text.trim()}
            onClick={() => void send(3)}
          >
            3 directions
          </button>
        )}
        <Speak onText={(said) => setText((t) => (t ? `${t} ${said}` : said))} />
        <label className="ml-auto flex items-center gap-2 text-sm">
          Change
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            className="rounded-md border border-line bg-white px-2 py-1.5"
          >
            {Object.entries(MODES).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <select
            aria-label="Quality"
            value={studio ? "studio" : "quick"}
            onChange={(e) => onStudio(e.target.value === "studio")}
            className="rounded-md border border-line bg-white px-2 py-1.5"
          >
            <option value="quick">Quick plan</option>
            <option value="studio">Studio plan, slower</option>
          </select>
        </label>
      </div>
    </form>
  );
}

const LONGEST_NOTE = 60_000;

/** Records a request. Offcut's own speech model writes it down; the recording is not kept. */
function Speak({ onText }: { onText: (text: string) => void }) {
  const recorder = useRef<MediaRecorder | null>(null);
  const [state, setState] = useState<"idle" | "listening" | "writing">("idle");
  const [error, setError] = useState("");
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((t) => t.stop()), []);

  const start = async () => {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const pieces: Blob[] = [];
      const limit = setTimeout(() => r.state === "recording" && r.stop(), LONGEST_NOTE);
      r.ondataavailable = (e) => pieces.push(e.data);
      r.onstop = async () => {
        clearTimeout(limit);
        stream.getTracks().forEach((t) => t.stop());
        setState("writing");
        try {
          const response = await fetch("/api/speech", { method: "POST", body: new Blob(pieces) });
          const data = await response.json();
          if (!response.ok) throw new Error(data.detail ?? "The recording was not understood.");
          if (data.text) onText(data.text);
          else setError("No speech was heard.");
        } catch (e) {
          setError((e as Error).message);
        }
        setState("idle");
      };
      recorder.current = r;
      r.start();
      setState("listening");
    } catch {
      setError("The microphone is not available.");
    }
  };

  return (
    <>
      <button
        type="button"
        className="tool"
        aria-pressed={state === "listening"}
        disabled={state === "writing"}
        onClick={() => (state === "listening" ? recorder.current?.stop() : void start())}
      >
        {{ idle: "Speak", listening: "Stop recording", writing: "Writing it down" }[state]}
      </button>
      {error && <span role="alert" className="text-sm text-off">{error}</span>}
    </>
  );
}
