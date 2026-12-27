"use client";

import { useState } from "react";
import { api, clock, type Job, type Project, type Source } from "./api";
import { LAYOUTS, NEEDS_BOX, SHAPES } from "./edit/framing.ts";
import { isOn, type Aspect, type EditOp } from "./edit/model.ts";
import { settings } from "./edit/plan.ts";
import { Choice, Slider } from "./fields";
import { Stages, useJob } from "./jobs";
import { commit, geometry, previewOp, putOp, saved, useEditor } from "./store";

/** The shape of the finished picture, and what part of each shot it shows. */
export function FramePanel(props: { project: Project; source: Source; reload: () => Promise<void> }) {
  const { project, source, reload } = props;
  const edl = useEditor((s) => s.edl);
  const frame = useEditor((s) => s.playhead.frame);
  const range = useEditor((s) => s.range);
  const [error, setError] = useState("");
  const [all, setAll] = useState("");
  const { tpf, fps, total } = geometry(edl);
  const aspect = edl.aspect ?? "source";
  const framed = edl.ops.filter((o) => o.type === "reframe");
  const shot = framed.find((o) => isOn(o) && o.startTick <= frame * tpf && frame * tpf < o.endTick);
  const jobs = project.jobs.filter((j) => j.kind === "reframe");
  const running = jobs.find((j) => j.status === "running");
  const marked = range.in !== null || range.out !== null;

  const plan = async (shape: Aspect, layout?: string) => {
    setError("");
    await saved();
    try {
      await api(`/projects/${project.id}/reframe`, {
        sourceId: source.id, aspect: shape, ...(layout && { layout }),
      }); // prettier-ignore
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const choose = (shape: Aspect) => {
    if (shape === aspect) return;
    // The first new shape needs a look at every shot. Later ones use what was found.
    if (shape !== "source" && !framed.length) void plan(shape);
    else commit(`Changed the shape to ${shape === "source" ? "that of the recording" : shape}`, { aspect: shape });
  };
  const open = edl.opening;

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Shape of the picture">
        {SHAPES.map(([id, name]) => (
          <button
            key={id}
            type="button"
            className="tool"
            aria-pressed={aspect === id}
            disabled={Boolean(running)}
            onClick={() => choose(id)}
          >
            {name}
          </button>
        ))}
      </div>
      {running && <Progress key={running.id} job={running} onChange={reload} />}
      {!running && jobs[0]?.status === "failed" && (
        <p role="alert" className="text-off">The framing was not finished: {jobs[0].error}</p>
      )}
      {!running && jobs[0]?.status === "succeeded" && jobs[0].notes.length > 0 && (
        <p className="text-sm text-soft">{jobs[0].notes.join(" ")}</p>
      )}
      {error && <p role="alert" className="text-off">{error}</p>}

      {aspect === "source" ? (
        <p className="text-soft">
          Choose another shape and Offcut follows the person or action in every shot. The recording
          stays whole, so you can go back or export several shapes.
        </p>
      ) : (
        <>
          <section className="space-y-3 border-t border-line pt-3">
            <h3 className="font-medium">This shot</h3>
            {shot ? (
              <>
                <p className="text-sm text-soft">
                  {clock(shot.startTick / tpf / fps)} to {clock(shot.endTick / tpf / fps)}.{" "}
                  {shot.reason}.
                </p>
                <FramingFields op={shot} />
                <p className="text-sm">
                  Drag the picture to move what is shown. It holds from this moment until the next
                  shot.
                </p>
              </>
            ) : (
              <p className="text-sm text-soft">
                This part has no framing of its own, so all of it is shown over a blurred copy.
              </p>
            )}
          </section>
          <section className="space-y-3 border-t border-line pt-3">
            <h3 className="font-medium">Every shot</h3>
            <Choice label="Layout" value={all} options={{ "": "What suits each shot", ...LAYOUTS }} onChange={setAll} />
            <button
              type="button"
              className="tool"
              disabled={Boolean(running)}
              onClick={() => void plan(aspect, all)}
            >
              Frame every shot again
            </button>
            <p className="text-sm text-soft">Shots you changed yourself stay as they are.</p>
          </section>
        </>
      )}

      <section className="space-y-2 border-t border-line pt-3">
        <h3 className="font-medium">First line</h3>
        {open ? (
          <p className="text-sm">
            The video opens with {clock(open.startTick / tpf / fps)} to{" "}
            {clock(open.endTick / tpf / fps)} of the recording.
          </p>
        ) : (
          <p className="text-sm text-soft">
            Mark a strong line with I and O to play it before everything else.
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            className="tool"
            disabled={!marked}
            onClick={() => {
              const [a, b] = [range.in ?? 0, range.out ?? total];
              commit("Moved a line to the front", { opening: { startTick: a * tpf, endTick: b * tpf } });
              useEditor.setState({ range: { in: null, out: null } });
            }}
          >
            Open with the marked range
          </button>
          {open && (
            <button type="button" className="tool" onClick={() => commit("Put the first line back", { opening: null })}>
              Put it back
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function Progress({ job: initial, onChange }: { job: Job; onChange: () => void }) {
  return <Stages job={useJob(initial, onChange)} />;
}

/** The settings of one shot. */
export function FramingFields({ op }: { op: EditOp }) {
  const p = settings(op);
  const change = (params: Record<string, unknown>, label: string) =>
    putOp(label, { ...op, params: { ...op.params, ...params } });
  // Layouts with a second picture need to know where that is in the recording.
  const options = Object.fromEntries(
    Object.entries(LAYOUTS).filter(([id]) => p.box || !NEEDS_BOX.includes(id)),
  );
  return (
    <>
      <Choice label="Layout" value={p.layout} options={options} onChange={(layout) => change({ layout }, "Changed a layout")} />
      {p.layout === "stack" && (
        <Slider
          label="Upper part" min={0.2} max={0.7} step={0.01} value={p.share}
          show={(v) => `${Math.round(v * 100)}%`}
          onMove={(share) => previewOp({ ...op, params: { ...op.params, share } })}
          onDone={(share) => change({ share }, "Changed a layout")}
        />
      )}
      {p.layout === "pip" && (
        <Choice
          label="Corner"
          value={p.corner}
          options={{ topLeft: "Top left", topRight: "Top right", bottomLeft: "Bottom left", bottomRight: "Bottom right" }}
          onChange={(corner) => change({ corner }, "Moved the facecam")}
        />
      )}
      {!p.box && <p className="text-sm text-soft">No facecam was found in this shot, so there are no facecam layouts.</p>}
    </>
  );
}
