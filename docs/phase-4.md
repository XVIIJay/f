# Phase 4: Polish

Offcut now adds zooms, sound effects, music, captions and visual effects to the cut. You can change each one in the
editor, and the preview shows what the export will show.

## How to use it

- **Ask:** "energetic, with pop captions and playful music" fills everything. The plan shows how many of each it
  would add; switch a kind off before you press Run. "Change" limits a request to one kind.
- **Edits:** every zoom, effect, caption, sound, piece of music, speed change and volume change, with its reason.
  Open one for its settings, other options, or Regenerate. "How much" makes a whole kind stronger or weaker, and
  "Remove all" removes it.
- **Timeline:** one row per kind. Drag an edit to move it, or its edges to change its length. "Off" hides a kind.
- **Captions:** six styles, size, colours, swear words, and how names are written in every project.
- **Library:** search by meaning, listen, add, favourite or ban, and add your own files with their licence.
- **Subtitles and credits:** SRT, VTT or plain text, every file the edit uses with its licence, and the credit text to
  publish. The built-in music needs that credit.

## Measured

Machine: 4 CPU cores, no GPU. Footage: the lecture from the earlier phases. All edits below were planned by the
simple rules.

| Measure | Brief | Result |
|---|---|---|
| Render a 15 minute 1080p video with captions, zooms, sounds and music | 10 min | 8 min 23 s, of which 1 min 20 s is the final check |
| Render the 63 s video | | 45 s, 6.5 s of it the check |
| Preview against export: frames that differ, with speed changes and a held picture | 0 | 0 of 796 |
| Preview against export: sound offset, normal speed | | 0.0 ms |
| Preview against export: loudness where the speed is changed | | within 0.3 dB |
| Preview against export: effects, 16 pictures compared by eye and by average difference | | same, apart from the pattern of film grain |
| Sound effects on their frame | 1 frame | Within a quarter of a frame, tested on the finished sound |
| Zooms on a face where the whole face is visible (15 min video) | above 92% | 21 of 23 (91%). In the other two no face could be found in the picture |
| Captions slower than 20 characters a second (15 min video) | all | 97.5% of the planned captions. The rest are said that fast |
| Captions that cover a face | none | 0 of 197 checked |
| Major joins within 80 ms of a beat (15 min video) | | 40 of 51. The others had no beat near enough without cutting a word |
| Loudness and peak of the 15 min video | -14 LUFS, at most -1 dBTP | -14.5 LUFS, -1.5 dBTP |
| Flashes in one second | at most 3 | 0 in planned edits; the compiler refuses more than 3 |
| Preview playback with every effect, 20 s | | 574 of 595 frames shown, at most 3 missed in a row |
| Captions wrong by word (WER) | below 6% | **Not measured.** I had no transcript written by a person to compare with |
| Plans valid on the first attempt | above 95% | **Not measured.** Needs a real model |

Two targets are missed by little. For **reading speed**, fast speech could be shortened to its meaning, but then the
caption no longer says what is heard; that needs a language model and your agreement. For **zooms**, a tracker that
follows a head turned away would help more than a stricter rule.

## Which model plans

The five polish agents work with rules, without any model. With Claude or a local model they were tested only with
scripted answers. **No real request was made: there was no API key here.** Without a model there is no translation
and no judgement of jokes, and stressed words are chosen by loudness and length.

## Fixed on the way

- "Options" for a sound you added yourself failed.
- Keyboard shortcuts stopped working after a slider was used.
- The preview check counted a stand-in picture, shown for an instant while jumping, as the exact one.
- Film grain was stronger in the preview than in the export.
- Captions said very fast now appear a little before their first word.

## Not done, by section of the brief

| Section | Missing | Planned |
|---|---|---|
| 7.4, 13 | Text and effects behind a person. It needs a segmentation model | Open |
| 7.4 | Transitions that mix two shots, such as crossfades. There are dips to black and white, and a whip | Open |
| 7.4 | Slow motion with invented in-between frames. Slow parts repeat frames | Open |
| 7.5 | Matching a track to the video's energy section by section. Tracks are chosen by mood and tempo | Open |
| 7.6 | Knowing who speaks. You can choose a colour for a speaker by hand | Open |
| 7.6 | Chinese, Japanese and Korean letters in captions; there is no font for them yet. Arabic and Hebrew work | Open |
| 8 | A model that searches the library itself. It gets a list, cut to the closest 120 if it is long | Open |
| 8 | The Critic, which looks at the result and asks for a second round | Phase 6 |
| 10 | Keyframes and locking a whole track | Open |

## Limits

- Tested on one kind of footage, a lecture. Game displays are found by what stays still while the picture moves;
  that was tested only on artificial pictures.
- The preview was tested only in Chromium.
- The preview is quieter than the export, because loudness is set during export.
- The first use of a built-in track downloads it, so it needs the internet once.

## Tests

183 automated: 171 in Python, 10 of them against the real services, and 12 in TypeScript.
`web/tests/polish.browser.cjs` uses every new part of the real editor, also against the built containers.
`preview_check.py`, now with speed changes, sounds and music, and the older browser scripts pass too.
`scripts/polish_check.py` measured the table. There is still no CI that runs them.
