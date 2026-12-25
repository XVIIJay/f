"""Measure an edit against the source: words lost, and what the cuts removed.

Usage: python scripts/measure.py EDITED.mp4 EDL_ID
Transcribes the finished file and aligns it with the words the edit meant to keep. Speech
recognition is not perfectly repeatable, so differences far from any cut are counted separately:
they show the noise level of this measurement.
"""

import difflib
import os
import re
import sys
import tempfile
from pathlib import Path
from typing import Any

import httpx

from offcut.activities import transcriber
from offcut.analysis.audio import to_mono_16k
from offcut.media.proxy import decode_pcm
from offcut.timebase import TICKS_PER_SECOND

NEAR = 0.35  # seconds from a cut


def normal(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def main() -> None:
    api = httpx.Client(
        base_url=os.environ["OFFCUT_API_URL"],
        headers={"Authorization": f"Bearer {os.environ['OFFCUT_API_TOKEN']}"},
    )
    edl = api.get(f"/edls/{sys.argv[2]}").json()["edl"]
    words = api.get(f"/sources/{edl['sources'][0]['id']}/transcript").json()["words"]
    words = [w for w in words if normal(w["text"])]
    cuts = [
        (o["startTick"] / TICKS_PER_SECOND, o["endTick"] / TICKS_PER_SECOND)
        for o in edl["ops"]
        if o["enabled"]
    ]

    def removed(w: dict[str, Any]) -> bool:
        return any(a <= (w["start"] + w["end"]) / 2 < b for a, b in cuts)

    words = [w for w in words if not removed(w)]  # whole words are cut on purpose
    with tempfile.TemporaryDirectory() as tmp:
        mono = to_mono_16k(decode_pcm(Path(sys.argv[1]), Path(tmp) / "a.pcm"))
    heard = [normal(w.text) for w in transcriber().transcribe(mono).words if normal(w.text)]
    expected = [normal(w["text"]) for w in words]
    near = {
        i
        for i, w in enumerate(words)
        if any(w["start"] - NEAR < b and w["end"] + NEAR > a for a, b in cuts)
    }
    lost_near, lost_far, examples = 0, 0, []
    for tag, a, b, c, d in difflib.SequenceMatcher(None, expected, heard, False).get_opcodes():
        if tag not in ("replace", "delete") or "".join(expected[a:b]) == "".join(heard[c:d]):
            continue
        hit = [i for i in range(a, b) if i in near]
        lost_near += len(hit)
        lost_far += (b - a) - len(hit)
        if hit:
            examples.append(
                f"{words[a]['start']:.1f}s {' '.join(expected[a:b])!r} -> {' '.join(heard[c:d])!r}"
            )
    far = len(words) - len(near)
    print(f"words: {len(words)}; beside a cut: {len(near)}")
    print(f"differ beside a cut: {lost_near} ({100 * lost_near / max(len(near), 1):.2f}%)")
    print(
        f"differ elsewhere:    {lost_far} ({100 * lost_far / max(far, 1):.2f}%) - recogniser noise"
    )
    print("\n".join(examples))


if __name__ == "__main__":
    main()
