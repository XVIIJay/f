"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type LibraryItem } from "./api";
import { roomFor } from "./edit/kinds.ts";
import { Tick } from "./fields";
import { addOp, geometry, putOp, useEditor } from "./store";

const KINDS = { sound: "Sounds", music: "Music", picture: "Pictures" };
const CATEGORIES = ["impact", "whoosh", "riser", "comedic", "interface", "ambience", "sting"];
type Kind = keyof typeof KINDS;

/** Put a library file into the edit at the playhead. */
function place(item: LibraryItem) {
  const { edl, playhead, openOp } = useEditor.getState();
  const { fps, total, tpf } = geometry(edl);
  const { asset } = item;
  const at = Math.min(playhead.frame, total - 1);
  const label = `Added “${asset.name}”`;
  if (asset.kind === "sound") return addOp(label, "sfx", [at, at + 1], { assetId: asset.id }, asset);
  if (asset.kind === "picture") {
    const end = Math.min(total, at + Math.round(3 * fps));
    return addOp(label, "effect", [at, end], { kind: "overlay", assetId: asset.id }, asset);
  }
  const room = roomFor(edl, "music", at, tpf);
  if (room) return addOp(label, "music", [at, room[1]], { assetId: asset.id }, asset);
  const now = edl.ops.find(
    (o) => o.type === "music" && o.enabled !== false && o.startTick <= at * tpf && at * tpf < o.endTick,
  )!;
  useEditor.setState({ openOp: now.id ?? openOp });
  putOp(`Changed the music to “${asset.name}”`, {
    ...now,
    params: { ...now.params, assetId: asset.id, firstBar: 0 },
  });
}

export function LibraryPanel() {
  const [kind, setKind] = useState<Kind>("sound");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState("");
  const [adding, setAdding] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    try {
      const search = new URLSearchParams({ kind, q: query });
      setItems(await api<LibraryItem[]>(`/assets?${search}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [kind, query]);
  useEffect(() => {
    const wait = setTimeout(() => void load(), query ? 250 : 0);
    return () => clearTimeout(wait);
  }, [load, query]);
  useEffect(() => () => audio.current?.pause(), []);

  const attempt = async (job: () => Promise<unknown>) => {
    setError("");
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const listen = (item: LibraryItem) =>
    attempt(async () => {
      audio.current?.pause();
      if (playing === item.id) return setPlaying("");
      setPlaying(item.id);
      const { url } = await api<{ url: string }>(`/assets/${item.id}/media`);
      const next = new Audio(url);
      next.volume = 0.6;
      next.onended = () => setPlaying("");
      audio.current = next;
      await next.play();
    });
  const mark = (item: LibraryItem, wanted: "favourite" | "banned") =>
    attempt(async () => {
      const mark = item.mark === wanted ? null : wanted;
      const next = await api<LibraryItem>(`/assets/${item.id}/mark`, { mark }, "PUT");
      setItems((all) => all!.map((x) => (x.id === item.id ? next : x)));
    });

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex" role="group" aria-label="What to show">
          {(Object.keys(KINDS) as Kind[]).map((k) => (
            <button
              key={k}
              type="button"
              className="tool rounded-none first:rounded-l-md last:rounded-r-md"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
            >
              {KINDS[k]}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Search the library"
          placeholder="Search, such as “something breaks”"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-w-40 flex-1 rounded-md border border-line bg-white px-2 py-1.5 text-sm"
        />
        <button type="button" className="tool" aria-expanded={adding} onClick={() => setAdding(!adding)}>
          Add your own
        </button>
      </div>
      {adding && (
        <OwnFile
          kind={kind}
          onDone={() => {
            setAdding(false);
            void load();
          }}
        />
      )}
      {error && <p role="alert" className="mb-2 text-sm text-off">{error}</p>}
      <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto border-t border-line">
        {items?.length === 0 && (
          <li className="py-3 text-soft">
            {query ? "Nothing fits that search." : `You have not added any ${KINDS[kind].toLowerCase()} yet.`}
          </li>
        )}
        {items?.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 pr-2">
            <span className="min-w-32 flex-1">
              <span className={`font-medium ${item.mark === "banned" ? "text-soft line-through" : ""}`}>
                {item.asset.name}
              </span>
              <span className="block text-sm text-soft">
                {[
                  item.asset.kind === "sound" && item.category,
                  item.seconds > 0 && `${item.seconds < 10 ? item.seconds.toFixed(1) : Math.round(item.seconds)} s`,
                  item.bpm && `${Math.round(item.bpm)} bpm`,
                  item.moods.slice(0, 3).join(", "),
                  item.builtIn ? item.author : "yours",
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </span>
            <span className="flex gap-1">
              {item.asset.kind !== "picture" && (
                <button type="button" className="tool" onClick={() => void listen(item)}>
                  {playing === item.id ? "Stop" : "Listen"}
                </button>
              )}
              <button type="button" className="tool" onClick={() => place(item)}>
                Add
              </button>
              <button
                type="button"
                className="tool"
                aria-pressed={item.mark === "favourite"}
                title="Offcut uses favourites first"
                onClick={() => void mark(item, "favourite")}
              >
                Favourite
              </button>
              <button
                type="button"
                className="tool"
                aria-pressed={item.mark === "banned"}
                title="Offcut never picks it again"
                onClick={() => void mark(item, "banned")}
              >
                Ban
              </button>
              {!item.builtIn && (
                <button
                  type="button"
                  className="tool"
                  onClick={() =>
                    void attempt(async () => {
                      await api(`/assets/${item.id}`, undefined, "DELETE");
                      await load();
                    })
                  }
                >
                  Delete
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function OwnFile({ kind, onDone }: { kind: Kind; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("impact");
  const [licence, setLicence] = useState("");
  const [credit, setCredit] = useState("");
  const [mine, setMine] = useState(false);
  const [state, setState] = useState<"idle" | "sending">("idle");
  const [error, setError] = useState("");
  const box = "rounded-md border border-line bg-white px-2 py-1.5";
  return (
    <form
      className="mb-3 grid gap-2 rounded-lg bg-bench p-3 text-sm sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!file) return;
        setState("sending");
        setError("");
        const facts = new URLSearchParams({
          kind,
          name: name.trim() || file.name.replace(/\.\w+$/, ""),
          licence: mine ? "Made by me" : licence,
          ...(kind === "sound" && { category }),
          attribution: mine ? "" : credit,
        });
        try {
          await api(`/assets?${facts}`, file);
          onDone();
        } catch (x) {
          setError((x as Error).message);
          setState("idle");
        }
      }}
    >
      <label className="grid gap-1 sm:col-span-2">
        File
        <input
          type="file"
          accept={kind === "picture" ? "image/*" : "audio/*"}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <label className="grid gap-1">
        Name
        <input className={box} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
      </label>
      {kind === "sound" && (
        <label className="grid gap-1">
          Category
          <select className={box} value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      )}
      <div className="sm:col-span-2">
        <Tick label="I made this myself" value={mine} onChange={setMine} />
      </div>
      {!mine && (
        <>
          <label className="grid gap-1">
            Licence
            <input
              className={box}
              value={licence}
              maxLength={200}
              placeholder="What allows you to use it"
              onChange={(e) => setLicence(e.target.value)}
            />
          </label>
          <label className="grid gap-1">
            Credit to publish
            <input className={box} value={credit} maxLength={300} onChange={(e) => setCredit(e.target.value)} />
          </label>
        </>
      )}
      <span className="flex items-center gap-3 sm:col-span-2">
        <button
          type="submit"
          className="tool"
          disabled={!file || (!mine && !licence.trim()) || state === "sending"}
        >
          {state === "sending" ? "Adding" : "Add to the library"}
        </button>
        {error && <span role="alert" className="text-off">{error}</span>}
      </span>
    </form>
  );
}
