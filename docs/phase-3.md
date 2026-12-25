# Phase 3: Brain

Say what the video should become. Offcut works out what happens in the footage, shows a plan with its real
length, and changes nothing until you press Run.

## How to use it

- **Ask:** type or speak a request, on the first screen or beside the timeline. The plan shows the story
  beats, finished length, pace, suggested music and effects, and what it assumed. Then **Run**, **Change**,
  **Give me 3 directions** or try something else.
- **Part of the video:** select a clip, a cut or a range first. The request then changes nothing outside it.
- **One cut:** in Cuts, press Options for other ways to make it, or Regenerate for a new plan of that part.
- **Quality:** Studio lets a Claude planner search the footage, test parts of its plan and look at single
  pictures. It takes longer and costs more. Without Claude it changes nothing.
- Every run is a new version. Cuts you made or locked by hand stay, unless the request says otherwise.

## Which model plans

| Planner | Tested here |
|---|---|
| Simple rules, without a model | Yes, on real footage |
| A model on your own machine | Yes, but only a small one (Qwen3 4B) on the 90 s clip, and it did not do well. See below |
| Claude | **Only against a stand-in server. No real request was made: there was no API key here** |

Setup is in the README. The rules read lengths, pace, and "remove" or "keep" with a topic. They do not
understand anything else, choose music, or judge humour. When they step in for a model, the card says so.

## Measured

Machine: 4 CPU cores, no GPU. Footage: 20 minutes of a lecture, planned by the simple rules.

| Request | Asked | Result |
|---|---|---|
| Make a 5 minute version | 5:00 | 4:56 |
| Keep the best 60 seconds | 1:00 | 0:59 |
| 2 minutes, fast | 2:00 | 1:59 |
| Relaxed, about 10 minutes | 10:00 | 9:49 |

| Measure | Brief | Result |
|---|---|---|
| Kept moments without the setup they need | 0 | 0 |
| Kept words partly cut, by their times | below 0.5% | 0.24% of 6151 |
| Words that differ beside a cut, listening to the 5 minute version | below 0.5% | 5 of 631 (0.8%) |
| Model plans valid on the first attempt | above 95% | Not measured; needs Claude |
| First plan of a 20 minute file, then later plans | | 17 s, then about 1 s |
| Plan on the first screen, counted from the upload (90 s clip) | | 25 s |

The two word measures disagree. The second transcribes the finished sound again, and that alone changes about
1 to 3 words in 100 far from any cut. So the target is met by word times, but not proven by listening.

**The small local model** was asked for a 40 second version of the 90 second clip. In the last run each answer
was refused with a precise reason: a moment both kept and removed, then 65 seconds of moments that must stay,
then an opening moment it had also removed. After three attempts the rules took over and reached 40.5 seconds. An
earlier run was accepted on the second attempt but came out at 55 seconds, which is why length is now
checked too. It needed 6 minutes to describe the clip and about 2 per answer on this CPU. Models this small
are not good enough to plan; use a larger one.

## Fixed on the way

- Cuts between sentences clipped a soft "s" at the end of words. They now leave more room.
- Moments removed side by side could leave one to six frames between them, seen as a flash.
- A request typed right after the upload was refused until the preview copy was finished. It now waits.
- Projects transcribed with another speech model could not be edited. They are now transcribed again.

## Not done, by section of the brief

| Section | Missing | Planned |
|---|---|---|
| 4 | Laughter and shouts, who is speaking, voice pitch, music beats | Open. The models found were too heavy for a CPU or came from sources I did not trust |
| 4 | Faces, text on screen, game HUDs and menus | Phase 4 and 8 |
| 5 | Modes other than cutting | Phase 4 and 5 |
| 7.1 | Speed ramps, sound that starts before or ends after its picture (J and L cuts) | Phase 4 |
| 7.1 | Moving a strong moment to the start. A plan can only start later in the video | Open |
| 7.1 | A pacing curve you draw yourself | Open |
| 8 | Searching for music and other assets | Phase 4 |

## Limits

- Music and effects on the card are suggestions. Nothing adds them yet, and the card says so.
- Search by meaning works best in English.
- The value of a moment is an estimate from words, sound and motion. Only a real model judges humour.
- Not tested: footage other than the lecture, and hostile text in footage against a real model. Tests with
  a scripted model cover what such text could change.

## Tests

119 automated: 111 in Python (8 against the real services) and 8 in TypeScript. `ask.browser.cjs` drives
planning in the real editor, and `editing.browser.cjs` still passes. Both also ran against the built
containers. `scripts/plan_check.py` produced the table of lengths. There is still no CI that runs them.
