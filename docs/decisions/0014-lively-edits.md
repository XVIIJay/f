# 14. Lively edits: big words, single-word captions, a camera that keeps moving

**Where it comes from.** We studied the eight most recent public videos of Pause (@pausevfx), a tool that edits
gaming videos, in December 2026. Nothing of theirs is in this repository. What their edits have in common:
one word of caption at a time, a few huge decorated words that look different every time, dark surroundings
around one lit subject, blur on every fast zoom, a slow camera in between, and a sound under most moves.

**Only when asked for.** All of this belongs to the paces "fast" and "frantic". A calm edit looks as before.

**The planner picks words, not looks alone.** Big words must be said in the video, close to the event they were
chosen for. Code finds them in the transcript, so they appear with the first word and a model cannot invent text.
Words that say nothing alone ("I'll", "that's") are refused, no word is shown big twice, and two designs in a
row are never the same.

**Text never fights.** Big words go to the middle, the bottom or the top, wherever faces are seldom, and always
leave the strip free where captions are. If every place is on a face, only a strong moment gets big words. A
single-word caption leaves out what the big words already say. The compiler works that out, so deleting the big
words brings the caption back. Subtitle files always have every word.

**Every visible move has a sound, but not two at once.** `accents()` runs last, over what the other agents
placed. It adds quiet sounds only where nothing else sounds within 0.35 seconds.

**The camera drifts** in every gap of two seconds or more. A drift eases in and out over its whole length, or
begins or ends on a cut, so it never jumps.

**Motion blur** is the average of up to 24 pictures along the way of the camera, in the export and in the
preview's shader. Exported projects for other editors have the same zooms as keyframes, without this blur.

**Same on both sides.** Layout and movement are plain numbers in Python and TypeScript, tested with
`fixtures/polish-cases.json`.
