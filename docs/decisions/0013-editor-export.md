# 13. Projects for Premiere Pro, Resolve and OTIO

**Decision.** One ZIP holds Final Cut Pro 7 XML for Premiere, FCPXML 1.7 for Resolve, OTIO for everything else,
and the media all three share. A neutral timeline is built once, and three small writers turn it into files.

**Nothing is silently different.** Before the export, a report says for every kind of edit whether it stays
editable, is approximated, becomes a finished clip, or is left out. After writing, each file is parsed again and
clip counts, places, lengths, sources, volumes and scale are compared with the edit. A project that differs is
not published.

| Part of the edit | How it arrives |
|---|---|
| Cuts, sounds, music, volume | Clips on named tracks, with volume keyframes |
| Zooms and framing | Scale and position keyframes. Not in OTIO, which has no standard for them |
| Captions and titles | Transparent pictures, plus an SRT file with the text |
| Speed changes, freezes, effects, transitions, split layouts | Finished clips on a track above the recording |

**Why speed changes are finished clips.** The programs disagree on how keyframes count on a retimed clip, and
we could not check it in the programs themselves. A finished clip is less flexible but cannot be wrong.

**Rejected.** Writing `.prproj` directly: the format is private and changes. A Premiere panel (UXP): later,
because it needs Premiere to develop and test.

**Captions as pictures** look the same everywhere. As text, each program would use its own fonts and breaks.
