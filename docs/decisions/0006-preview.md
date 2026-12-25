# 6. How the browser preview stays true to the export

An HTML `<video>` cannot jump over hundreds of cuts without gaps, and does not say which frame is showing.
The editor therefore decodes the proxy itself with WebCodecs and schedules sound with Web Audio.

- The proxy has the same frame numbers as the source, so "frame 1042" means the same in the timeline, the
  EDL, the preview and the render.
- The rule that turns cuts into segments exists twice: `compiler.py` and `web/src/edit/model.ts`. Both are
  tested against `fixtures/compiler-cases.json`. The server's compiler always has the last word.
- Joins use the same 8 ms fades as the render. The audio clock leads and pictures follow it.
- Scrubbing shows the nearest keyframe first (one per half second), then the exact frame.
- `mp4.ts` reads only the files our own workers write. It is not a general MP4 reader.

**Since Phase 4** the same is true for effects: `look.py` and `look.ts` say what each frame looks like as plain
numbers, and `fixtures/polish-cases.json` holds both to the same answers, as it does for caption layout and the
sound mix. The preview then draws with a WebGL2 shader, the export with OpenCV. Both use the same font files,
which the API serves.

**Limits.** It needs WebCodecs for video and audio, and was only tested in Chromium. Browsers without it get a message
instead of a preview. The preview is quieter than the export, because loudness is set during export.
