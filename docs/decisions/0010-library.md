# 10. Sounds, music and fonts, and the right to use them

**Decision.** Offcut comes with 45 sounds, 11 music tracks and three font families. `backend/library/README.md`
lists every maker and licence, and `build.py` shows how each file was made.

- **Sounds** are public domain (CC0): most from Kenney, rubberduck and artisticdude, some made by our own script.
- **Music** is by Kevin MacLeod (CC BY 4.0), which asks for a credit. It is downloaded from his site the first
  time a track is used and compared with a known fingerprint, so a changed file is refused.
- **An asset cannot exist without its licence.** Your own files need one too, or "I made this myself".
  "Subtitles and credits" lists everything an edit uses and writes the credit text for the description.

**In every edit** the length, level and bar lines of its files are stored with it, filled in by the server. An
old version therefore renders the same after the library changes. A file that any version uses cannot be deleted.

**Search** compares meaning, with the same small model as for footage, plus the words of the name. Without
the model, for example with no internet at first start, everything else in the library still works.

**Privacy.** The first use of a track tells incompetech.com the address of your server and which track. Your own
files never leave your storage. With a Claude planner, the names and moods in your library are sent to it.
