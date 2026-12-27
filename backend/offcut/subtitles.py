"""Captions as separate files, with the times of the finished video."""

from typing import Any, Literal

from .compiler import compile_edl
from .edl import EDL
from .media.captions import shown_text


def _clock(ms: int, mark: str) -> str:
    s, ms = divmod(ms, 1000)
    return f"{s // 3600:02}:{s // 60 % 60:02}:{s % 60:02}{mark}{ms:03}"


def subtitles(edl: EDL, form: Literal["srt", "vtt", "txt"]) -> str:
    plan = compile_edl(edl)
    style: dict[str, Any] = edl.caption_style.model_dump(by_alias=True) | {"uppercase": False}
    lines: list[tuple[int, int, str]] = []
    for x in plan.layers:
        if x.type != "caption":
            continue
        text = " ".join(shown_text(w, style) for w in x.params["words"])
        a, b = (round(f * 1000 * plan.rate_den / plan.rate_num) for f in (x.start, x.end))
        lines.append((a, b, text))
    if form == "txt":
        return "\n".join(text for _, _, text in lines) + "\n"
    mark = "," if form == "srt" else "."
    escape = (lambda t: t) if form == "srt" else _vtt
    blocks = [
        f"{n}\n{_clock(a, mark)} --> {_clock(b, mark)}\n{escape(text)}\n"
        for n, (a, b, text) in enumerate(lines, start=1)
    ]
    return ("WEBVTT\n\n" if form == "vtt" else "") + "\n".join(blocks)


def _vtt(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
