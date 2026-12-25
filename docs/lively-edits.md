# Lively edits

Ask for something like "Edit this like a top YouTuber: energetic, lots of zooms, sounds and effects". Words such as
hype, viral or gaming give the same pace. The choices behind it are in
[decision 14](decisions/0014-lively-edits.md).

## What is new

- **Captions:** three more styles. *One word* shows one word, or two or three short ones, sliding up from a
  blur. *Impact* is heavy capitals that pop in. *Neon* glows. One caption can have its own style.
- **Big words:** six designs (Sticker, Frost, Candy, Gold, Alert, Neon) and four ways to arrive. The picture
  behind them gets softer and darker.
- **Spotlight:** everything goes dark except one place, which can be followed.
- **Zooms:** motion blur, stronger punches at the highest pace, and a slow drift in between.
- **Sounds:** a matching sound under big words, pointers and camera moves.

All of it can be added and changed by hand under Edits, and is in the preview as well as the export.

## Measured

The same 90 second lecture clip and the same request, planned by rules, before and after:

| | Before | After |
|---|---|---|
| Length of the edit | 63.5 s | 61.8 s |
| Time with no camera move or effect | 65% | 11% |
| Zooms and camera moves | 13 | 22 |
| Sounds | 5 | 14 |
| Big words | 0 | 5 |
| Loudness | -14.3 LUFS | -14.3 LUFS |
| Export time | 42 s | 56 to 57 s |

Preview and export were compared in 15 frames of the new edit, among them words in the middle of arriving. The average
difference was 1.6 to 4.7 of 255.

## Missing or untested

- Words and effects **behind** a person or character. That needs the outline of the subject in every frame.
- Parts of the picture lifted out as tilted cards, and several pieces of music in one edit.
- Only lecture footage was available. Gameplay with a commentator was not tested, nor how these rules judge it.
- No Claude key was available, so a rule chose the words. It looks for stress, numbers and long words, and does
  not know what they mean.
- "Lively" was judged by looking at frames and by the numbers above, not by viewers.
