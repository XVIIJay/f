"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type Project, type ProjectSummary, type Source } from "@/api";
import { beginUpload } from "@/upload";

export default function Home() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<ProjectSummary[]>("/projects").then(setProjects, (e: Error) => setError(e.message));
  }, []);

  async function start(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const name = file.name.replace(/\.[^.]+$/, "").slice(0, 200) || "Untitled";
      const project = await api<Project>("/projects", { name });
      const source = await api<Source>("/sources/upload-session", {
        projectId: project.id,
        filename: file.name,
        sizeBytes: file.size,
      });
      beginUpload(source, file);
      router.push(`/p/${project.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto mt-6 grid max-w-6xl gap-14 lg:grid-cols-[3fr_2fr]">
      <section>
        <h1 className="max-w-xl font-display text-4xl text-balance leading-[1.05] font-bold tracking-tight sm:text-5xl">
          Raw footage in. Dead air out.
        </h1>
        <p className="mt-4 max-w-lg text-lg text-soft">
          Offcut finds the pauses where nothing is said and nothing happens, cuts them, and tells
          you why it made each cut.
        </p>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void start(e.dataTransfer.files[0]);
          }}
          className={`mt-8 flex min-h-56 cursor-pointer flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed bg-sheet p-8 text-center focus-within:border-keep ${over ? "border-keep" : "border-line hover:border-soft"}`}
        >
          <input
            type="file"
            accept="video/*,.mkv,.mxf,.ts,.flv"
            className="sr-only"
            disabled={busy}
            onChange={(e) => void start(e.target.files?.[0])}
          />
          <span className="btn">{busy ? "Starting upload" : "Choose a video"}</span>
          <span className="text-soft">or drop it here. Up to 50 GB; uploads can be paused.</span>
        </label>
        {error && (
          <p role="alert" className="mt-4 text-off">
            {error}
          </p>
        )}
      </section>
      <section>
        <h2 className="font-display text-xl font-semibold">Your projects</h2>
        {projects?.length === 0 && (
          <p className="mt-3 text-soft">Nothing here yet. Your first upload starts a project.</p>
        )}
        <ul className="mt-3 divide-y divide-line border-y border-line empty:hidden">
          {projects?.map((p) => (
            <li key={p.id}>
              <Link
                href={`/p/${p.id}`}
                className="flex items-baseline justify-between gap-4 py-3 hover:text-keep"
              >
                <span className="truncate font-medium">{p.name}</span>
                <time className="shrink-0 text-sm text-soft">
                  {new Date(p.createdAt).toLocaleDateString()}
                </time>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
