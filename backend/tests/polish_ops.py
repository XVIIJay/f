"""Ops of every kind, for tests."""

from typing import Any

from .test_compiler import TPF

SOUND = {
    "id": "hit", "kind": "sound", "name": "Hit", "sha256": "b" * 64, "samples": 4800,
    "transient": 960, "levelDb": -12.0,
}  # fmt: skip
MUSIC = {
    "id": "song", "kind": "music", "name": "Song", "sha256": "c" * 64, "samples": 40 * 96_000,
    "levelDb": -15.0, "bars": [i * 96_000 for i in range(40)],
}  # fmt: skip
PICTURE = {
    "id": "logo", "kind": "picture", "name": "Logo", "sha256": "d" * 64, "width": 64, "height": 32,
}  # fmt: skip
ASSETS = [SOUND, MUSIC, PICTURE]
TRACKS = {
    "speed": "v1", "zoom": "zoom", "reframe": "framing", "effect": "effects",
    "transition": "effects", "caption": "captions", "sfx": "sounds",
    "music": "music", "audioMix": "voice",
}  # fmt: skip


def op(type_: str, id_: str, start: int, end: int, tpf: int = TPF, /, **params: Any) -> dict:
    return {
        "id": id_, "type": type_, "startTick": start * tpf, "endTick": end * tpf,
        "track": TRACKS[type_], "params": params, "reason": "because", "confidence": 0.8,
        "createdBy": "ai", "locked": False,
    }  # fmt: skip


def words(text: str, step_ms: int = 300, **flags: Any) -> list[dict]:
    return [
        {"text": w, "startMs": i * step_ms, "endMs": i * step_ms + 250, **flags}
        for i, w in enumerate(text.split())
    ]
