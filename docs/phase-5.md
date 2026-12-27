# Phase 5: Outputs

One edit now becomes videos in any shape, a set of Shorts, and a project for Premiere Pro, DaVinci Resolve or any
editor that reads OTIO.

## How to use it

- **Frame:** choose 9:16, 4:5, 1:1 or 16:9. Offcut follows the person or action in every shot. Drag the picture to
  correct it; that holds until the next shot. Each shot can also show the whole picture over a blurred copy, or a
  facecam above, beside or in a corner. "First line" plays a strong line before everything else.
- **Shorts:** "Find Shorts" lists parts that could stand alone, with an estimated score, the reasons and the weak
  points. Each has up to three versions. Opening one makes a vertical edit of its own; the long video stays as it is.
- **Export, video:** several shapes at once, in H.264, HEVC, AV1 or ProRes.
- **Export, project:** a table first shows what stays editable, what is approximated and what becomes a finished
  clip. The ZIP holds the projects, the media, subtitles, the fonts used and the licences.
- **Ask:** "make it vertical for TikTok" works too.

## Measured

Machine: 4 CPU cores, no GPU. Footage: the lecture from the earlier phases, planned by the simple rules.

| Measure | Brief | Result |
|---|---|---|
| Main face inside the 9:16 picture | above 97% | 99.9%, compared with faces our own finder saw, not with labels made by a person |
| Finding people in 20 minutes, once per recording | | about 1 min |
| Finding Shorts in 20 minutes | | 2.3 s, 10 suggestions |
| Rendering a 44 s vertical Short | | 45 s |
| Captions over a face in that Short | none | 0 of 20 |
| Rendering 15 min 50 s of vertical 1080p video | 15 min in 10 min | 11 min 1 s, so about 10 min 26 s for 15 minutes. **Slightly missed** |
| Preview against export in 9:16, 7 pictures | | same picture; average difference 4.5 of 255, from the smaller preview copy |
| Exported projects, parsed again and compared with the edit | equal | equal, for all three formats |
| Playing back the exported project's own numbers, against our render | | picture within 0.7 of 255; sound within 5.1% |
| FCPXML against Apple's published definition, version 1.7 | valid | valid |
| Exporting a project: 90 s with one of every effect | | 30 s, 99 clips, 75 MB with the recording |

**The exported projects were never opened in Premiere Pro or Resolve.** Neither program was available here. The
checks above read the files with our own code and with the public OTIO tools. Please try one in your own program
before you rely on it.

The render target is missed by about 4%. Encoding video takes most of that time; following the subject adds little.
Three ways to meet it: more CPU cores, a graphics card that encodes video, or a faster encoder setting with
somewhat larger files. I left the quality as it was.

## Not done, by section of the brief

| Section | Missing | Planned |
|---|---|---|
| 7.7 | Telling two people apart when they swap places, and following whoever speaks | Open |
| 7.8 | Good judgement of what is interesting. Without a model, rules look at words, loudness and pace, and titles are often just the first sentence. The Claude version was tested only with scripted answers | Open |
| 11 | 4K60 was not measured. The renderer has no limit, but this machine is slow | Open |
| 12 | Panel inside Premiere, and `.prproj` files | Open |
| 12 | Editable speed changes and captions. They arrive as finished clips and pictures, with an SRT file | Open |
| 12 | Zooms, framing and volume in OTIO; it has no standard for them | Not planned |

## Limits

- Facecam layouts were tested only on artificial pictures, and all else on one kind of footage.
- Premiere may not show track names, because its import format has no field for them. Clips have names.
- The last loudness step is not in the project; the README in the ZIP gives the level to set.

## Tests

250 automated: 235 in Python, 16 of them against the real services, and 15 in TypeScript.
`web/tests/outputs.browser.cjs` uses shapes, dragging, Shorts and both exports in the real editor, also against
the built containers. The older browser scripts and `preview_check.py` pass too. There is still no CI that runs them.
