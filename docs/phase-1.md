# Phase 1: Spine

Upload, proxy, transcript, EDL schema, compiler, silence cuts, MP4 render.

## Result on a real 20-minute file

Test file: 20:00 of 1080p29.97 H.264 with Opus audio, 375 MB, cut from MIT OpenCourseWare 18.065
(Gilbert Strang, CC BY-NC-SA 4.0). It is not stored in this repository. Machine: 4 CPU cores, 15 GB RAM,
no GPU. Everything ran in the Docker Compose stack with cold caches.

| Step | Time from the start of its job |
|---|---|
| Upload checked, probed, audio split, speech found | 21 s |
| Transcript done, **ready to edit** | 2 min 50 s |
| 540p proxy done | 4 min 59 s |
| **Edit chosen to finished MP4** | 7 min 12 s |

20:00 became 17:04 with 168 cuts.

| Measure | Result | Target in the brief |
|---|---|---|
| Frames in the output | 30,708 of 30,708 planned | exact |
| Audio length against video | 0.6 ms | within 1 frame |
| Loudness, true peak | -14.5 LUFS, -1.4 dBTP | -14 LUFS, -1 dBTP |
| Words clipped by cuts | none found; at most 3 of 1,943 (0.15%) | under 0.5% |

**How clipped words were measured.** The finished video was transcribed again and compared with the
source transcript. Words beside a cut differed 1.5% of the time and words elsewhere 1.8%, so cuts add no
measurable loss. The three differences beside cuts were checked against the audio: all three words are in
the kept part. This was measured on an earlier render of the same 168 cuts. It is one speaker in one room;
the 30-video test set in the brief does not exist yet.

## Speed targets not met on this machine

The brief asks for a rough preview of a 60-minute 1080p60 source in 10 minutes, and a final 15-minute
render in 10 more. That source was **not** run. Scaling these figures by frame count gives about 30 minutes
for the proxy and 13 for the render on 4 cores. Options:

1. More cores or more workers. Video chunks already run in parallel across machines.
2. Hardware encoding (NVENC), which needs a GPU worker and a quality check.
3. Split the proxy into chunks too, so it also spreads across workers.

## Assumptions

- One source per edit. If a file has several audio tracks, track 1 is used plus any track not already
  mixed into it. This was tested with synthetic signals, not a real OBS recording.
- The first instruction is always "remove silence". Free-text prompts arrive in Phase 3.
- Output is SDR H.264 MP4 at the source's size, up to 60 fps. HDR input is tone-mapped.
- Transcription runs locally with Whisper `small`. No footage leaves the machine.

## Not done, by section of the brief

| Section | Missing |
|---|---|
| 2 | Sign-in and OpenTelemetry. Time per stage is stored in `usage_events` instead |
| 3 | Google Drive import, multicam, analysis while the upload is still running |
| 6 | Changing ops through the API, undo, branch, compare (Phase 2) |
| 7.1 | Fillers, false starts, repeated takes, meaningful pauses, J and L cuts |
| 11 | HEVC, AV1, ProRes, HDR output |
| 14 | Deleting projects and media, retention settings, clean-up of cached chunks |

Uploads were tested to 375 MB, not to the 50 GB limit.

## Tests

48 tests, all passing. 43 need only FFmpeg: compiler rules, silence rules, and golden-frame renders
in which every synthetic frame carries its own number and a flash and tone mark each second, so frame
choice and sync are read back from the finished file. They cover 25, 29.97, 30, 60 and variable frame rates,
HDR, rotation, and hostile uploads such as playlists disguised as MP4. 5 run against the real database,
storage and workflow engine, including isolation between workspaces.

The browser flow was driven by a script once, with a pause, a page reload and a resume in mid-upload. It is
not an automated test yet.
