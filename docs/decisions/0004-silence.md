# 4. What counts as silence

A passage is cut only when three signals agree: the speech detector hears nothing, the transcript has no
word there, and the **full output mix** is quiet. "Quiet" is halfway between the recording's room tone and
its speech level, and at least 12 dB below speech.

- Loud moments without words (laughter, impacts, game action) stay, even if they last 0.1 s.
- Whisper stretches short words across pauses, sometimes past a second. A word therefore protects only the
  part that overlaps detected speech, unless the detector missed the word completely.
- 60 to 120 ms of quiet is kept on each side of speech.

**Known limits.** Constant game sound or music leaves few passages quiet enough to cut. A quiet but
meaningful pause is cut like any other. Both need the moment graph, planned for Phase 3.
