# Phase 2: Editor

Timeline, preview, versions and transcript editing. Finding silence now takes about a second and opens the
editor at once. Rendering happens only on export.

## Measured

Machine: 4 CPU cores, no GPU, headless Chromium with software decoding, storage on the same machine.
Footage: the lecture from Phase 1.

**The preview against the exported file** (`scripts/preview_check.py`: 40 s of numbered frames at 29.97 fps
with real speech, 15 joins, including clips of 11 frames)

| Measure | Result |
|---|---|
| Frames in the preview that differ from the export | 0 of 794 |
| Sound offset, each of 16 seconds compared | 0.0 ms |
| Sound similarity with the export's gain and limiter applied, worst second | 0.993 of 1 |
| Picture against sound during playback, worst | 1.3 frames |

**Scrubbing**

| | 90 s clip, 12 cuts | 20 min, 345 cuts |
|---|---|---|
| Screen refreshes per second | 60 | 60 |
| New pictures per second, dragging over a tenth of the edit in 4 s | 50 | 42 to 44 |
| New pictures per second, dragging over the whole edit in 4 s | 34 | 26 |
| First picture after a jump, median and 95th percentile | 12, 24 ms | 19, 28 ms |
| Exact frame after a jump, median and 95th percentile | 67, 87 ms | 68, 79 ms |

The brief asks for 60 fps scrubbing. The interface holds 60. New pictures reach about 50 per second on a
slow drag, close to one for every frame crossed, and fewer on fast ones. Options: a second proxy at 270p
for scrubbing, or a keyframe every quarter second, which makes the proxy larger.

On the 20-minute edit a cut word is struck out in under 0.1 s and saved in about 0.1 s.

## How to use it

- **Transcript:** select words, press Delete. Select struck-through words and press Restore to bring them
  back.
- **Cuts:** every cut with its reason. Click one to play around it, or keep its footage. Find silence
  again at another pace without losing your own changes.
- **Timeline:** drag clip edges to trim, Alt-drag to slip, S to split, Delete to remove and close the gap, I and O to
  mark a range, M for a marker. Mute and solo per track. The Shortcuts button lists the rest.
- **History:** open, compare or branch from any version.

## Fixed from Phase 1

The proxy's progress stayed at 0% until the end on long files, although Phase 1 was believed to have fixed
it. The test only looked at the last value. It now fails if progress arrives only at the end.

## Not done, by section of the brief

| Section | Missing | Planned |
|---|---|---|
| 10 | Regenerate, Show alternatives, chat and voice beside the timeline | Phase 3 |
| 10 | Keyframes. No effect exists yet that could use them | Phase 4 |
| 10 | Comments, live cursors, roles. They need sign-in | Phase 8 |
| 10 | Locking a whole track. Single edits lock when you touch them | Open |
| 10 | Naming markers in the interface. The API supports it | Open |

## Limits

- One video track, one source. Clips keep their order; moving a clip elsewhere is not possible yet.
- Trimming, slipping and clicking joins need a pointer. The transcript, cut list and shortcuts cover the
  same edits from the keyboard.
- Tested in Chromium only. The preview is about 8.5 dB quieter than the export on the test footage.
- Two people editing one project do not overwrite each other: the second change is refused with a message
  and has to be repeated.
- Projects made before Phase 2 with several audio tracks need their footage uploaded again for the preview.

## Tests

69 automated: 61 in Python (6 against the real services) and 8 in TypeScript, including random edits
checked against a simple model and compiler cases shared by both languages. Two scripts drive the real
editor in a browser against a running stack: `editing.browser.cjs` makes every kind of edit and checks what
the server saved, `preview_check.py` makes the comparison above. There is no CI yet that runs them.
