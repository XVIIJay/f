# 3. Rendering

**Video** is split at fixed 60-second windows of source time and encoded in parallel, then joined without
re-encoding. Chunks are stored under a hash of their exact content, so changing one cut re-renders only
the window around it. Encoder settings are fixed per render when it starts.

**Audio** is assembled in one pass from per-track 48 kHz files, because joining separately encoded AAC
leaves gaps. Both edges of each join fade over 8 ms. That makes the brief's cut "at zero crossings"
unnecessary: the signal is already zero at the join.

**Loudness** is one constant gain to -14 LUFS plus a limiter at -2 dBFS, rather than FFmpeg's `loudnorm`,
whose dynamic mode changes levels within the edit. Limiting strong peaks lowers loudness, so the gain is
corrected once for it. The result can still end a little under -14; the report shows the measured value.

**Encoder:** x264 `veryfast`, CRF 18. On a 12 s lecture sample, `veryfast` was 2.3 times faster than
`fast` at the same CRF, with SSIM 0.9951 against 0.9964.

**Every render is read back** before it is published: frame count, timing, size, audio start and length,
a full decode, black frames, loudness and true peak. A failed structural check fails the render.
