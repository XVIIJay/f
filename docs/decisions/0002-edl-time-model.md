# 2. EDL time model and frame grid

**Decision.** Positions are integer ticks, 705,600,000 per second. Every common frame rate and 48 kHz
audio divide it exactly. Phase 1 op times are positions on the **source** timeline.

Each source gets a constant frame grid when probed: frame *n* is *n* / rate seconds after the container
starts. Proxy, analysis, EDL and render all use that grid. Variable-frame-rate files are conformed while
decoding, by the same filter for the proxy and the final render, instead of storing a second full-size
copy. `timestamps.npz` maps every grid frame to its original timestamp.

- Op edges must lie on a frame. The compiler rejects others and names the nearest frame.
- Silence cuts round inwards, so alignment never eats into the quiet kept around a word.
- Audio positions come from absolute ticks, never from summed lengths, so rounding cannot drift.
- Output frame rate is capped at 60.

**Consequence.** The compiler rejects every op type it does not implement; it never ignores one.

**Since Phase 4** every op is still placed on the source, also music, sounds and captions. The compiler works out
where that lands in the finished video. So an edit stays with its moment when something before it is cut,
and nothing has to be moved when the user changes a cut. Music covers a stretch of footage and plays through
the cuts inside it. Speed is a whole percentage, and the frame shown at each step is found with whole numbers
only, so Python and TypeScript cannot round differently.
