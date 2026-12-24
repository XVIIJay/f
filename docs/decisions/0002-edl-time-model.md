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

**Consequence.** Ops placed on the *output* (music, for example) will need a sequence-time track in
Phase 4. The compiler rejects every op type it does not implement; it never ignores one.
