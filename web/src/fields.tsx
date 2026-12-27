"use client";

import { useEffect, useRef, useState } from "react";

const BOX = "rounded-md border border-line bg-white px-2 py-1.5";

/** A slider that shows its effect while it moves and reports the end of a move once. */
export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show: (value: number) => string;
  onMove?: (value: number) => void;
  onDone: (value: number) => void;
}) {
  const { label, value, min, max, step, show, onMove, onDone } = props;
  const input = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(value);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => setNow(value), [value]);
  // React calls every movement "change"; the browser's own event marks the end of one.
  useEffect(() => {
    const el = input.current!;
    const finish = () => done.current(Number(el.value));
    el.addEventListener("change", finish);
    return () => el.removeEventListener("change", finish);
  }, []);
  return (
    <label className="grid grid-cols-[6rem_1fr_4rem] items-center gap-3 text-sm">
      {label}
      <input
        ref={input}
        type="range"
        className="w-full accent-keep"
        min={min}
        max={max}
        step={step}
        value={now}
        onChange={(e) => {
          setNow(Number(e.target.value));
          onMove?.(Number(e.target.value));
        }}
      />
      <span className="text-right">{show(now)}</span>
    </label>
  );
}

export function Choice(props: {
  label: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid grid-cols-[6rem_1fr] items-center gap-3 text-sm">
      {props.label}
      <select value={props.value} onChange={(e) => props.onChange(e.target.value)} className={BOX}>
        {Object.entries(props.options).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Tick(props: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="accent-keep"
        checked={props.value}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      {props.label}
    </label>
  );
}

export function Colour(props: { label: string; value: string; onDone: (colour: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(props.value);
  const done = useRef(props.onDone);
  done.current = props.onDone;
  useEffect(() => setNow(props.value), [props.value]);
  useEffect(() => {
    const el = input.current!;
    const finish = () => done.current(el.value);
    el.addEventListener("change", finish);
    return () => el.removeEventListener("change", finish);
  }, []);
  return (
    <label className="grid grid-cols-[6rem_1fr] items-center gap-3 text-sm">
      {props.label}
      <input
        ref={input}
        type="color"
        className="h-8 w-14 cursor-pointer rounded-md border border-line bg-white p-0.5"
        value={now}
        onChange={(e) => setNow(e.target.value)}
      />
    </label>
  );
}

/** Text that is saved when the field is left or Enter is pressed. */
export function Line(props: { label: string; value: string; hidden?: boolean; onDone: (text: string) => void }) {
  const [now, setNow] = useState(props.value);
  useEffect(() => setNow(props.value), [props.value]);
  const finish = () => {
    if (now.trim() && now.trim() !== props.value) props.onDone(now.trim());
    else setNow(props.value);
  };
  return (
    <input
      aria-label={props.label}
      value={now}
      onChange={(e) => setNow(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.currentTarget.blur()}
      className={`${BOX} w-full text-sm`}
    />
  );
}

/** A menu that closes with Escape or a click anywhere else. */
export function useMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  return { open, setOpen, box };
}
