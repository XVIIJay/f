# 9. How zooms, sounds, music, captions and effects are chosen and drawn

**One list of events.** The cut is settled first. Then `events.py` lists what happens in it: new parts, payoffs,
stressed words, fails, strong movement, each with its frame and where in the picture it is. Five agents
(camera, sound, composer, titles, effects) run at the same time on that list. Each fills in a small form that
names events by number. It cannot give a time, a file name or a pixel, so it cannot place anything outside
the video.

**Limits live in code, not in the prompt.** `arrange.py` turns the forms into ops, with a minimum distance
between edits, no sound twice within 90 seconds, at most two equal zooms in a row, and 1.08 to 1.35 times as the
normal zoom. The compiler has the last word: it refuses more than three flashes in any second, a zoom that
the footage is not sharp enough for, and an op without its file.

**Rules fill in the same forms.** If a model fails three times or the budget is used up, the rules take over for
that one kind, and the plan says so.

**Drawing.** The export draws in the video's own colour format (YUV 4:2:0) and only touches parts of the video
that have something to draw. Everything else goes straight to the encoder. That avoids colour shifts beside
effects and keeps rendering fast.

**Cuts and beats.** Music has to end with the video, and cuts must not touch words. So a join is moved onto a
beat only inside silence and by at most 0.35 seconds; if no beat is that near, it stays where it is. Tracks are
shortened or repeated at bar lines.

**Volume.** Everything is measured against the speech in the recording: "music at -8" means 8 dB below the
speaker, whatever the microphone was like. Music goes down further by 8 to 14 dB while somebody speaks.

**Speed.** Sound at another speed keeps its pitch, by overlapping the best fitting pieces (WSOLA). The preview
works from a compressed copy and may choose other pieces than the export. Both are correct and equally loud,
but their waves differ, so the preview check compares only loudness there.
