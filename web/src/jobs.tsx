"use client";

import { useEffect, useState } from "react";
import type { Job } from "./api";

const STAGES: Record<string, string> = {
  check: "Checking the upload",
  probe: "Reading the file",
  audio: "Separating the audio",
  listen: "Finding speech and silence",
  transcript: "Writing the transcript",
  proxy: "Making a preview copy",
  cuts: "Choosing the cuts",
  watch: "Looking at the picture",
  understand: "Finding the moments",
  plan: "Writing the plan",
  frame: "Finding who and what to show",
  shorts: "Comparing every part",
  short: "Making the Short",
  export: "Writing the project",
  video: "Rendering video",
  mix: "Mixing the sound",
  finish: "Checking the finished video",
};

/** The live state of a job. Calls onChange when it ends. */
export function useJob(initial: Job, onChange: () => void): Job {
  const [job, setJob] = useState(initial);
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
  return job;
}

export function Bar({ value, label }: { value: number; label: string }) {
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

export function Stages({ job, columns }: { job: Job; columns?: boolean }) {
  return (
    <ul className={`mt-4 grid gap-4 ${columns ? "sm:grid-cols-2" : ""}`}>
      {Object.keys(STAGES)
        .filter((n) => n in job.stages)
        .map((n) => {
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
  );
}
