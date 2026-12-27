"""OpenTimelineIO: tracks, clips and files. It has no common way to write zooms or volume, so those
are only kept as notes on the clips."""

import json
from typing import Any
from urllib.parse import quote

from .timeline import Clip, Timeline, Track


def write(t: Timeline) -> bytes:
    rate = float(t.rate)

    def time(value: int) -> dict[str, Any]:
        return {"OTIO_SCHEMA": "RationalTime.1", "rate": rate, "value": float(value)}

    def span(start: int, length: int) -> dict[str, Any]:
        return {
            "OTIO_SCHEMA": "TimeRange.1", "start_time": time(start), "duration": time(length),
        }  # fmt: skip

    def item(schema: str, name: str, **more: Any) -> dict[str, Any]:
        empty = {"metadata": {}, "effects": [], "markers": [], "enabled": True}
        return {"OTIO_SCHEMA": schema, "name": name, "source_range": None} | empty | more

    def clip(c: Clip) -> dict[str, Any]:
        m = t.file(c.media)
        length = max(m.frames, c.source + c.end - c.start)
        media = {
            "OTIO_SCHEMA": "ExternalReference.1", "name": m.name, "target_url": quote(m.file),
            "available_range": span(m.first, length), "metadata": {},
            "available_image_bounds": None,
        }  # fmt: skip
        note: dict[str, Any] = {}
        if c.motion:
            note["motion"] = [[k.at, k.scale, k.x, k.y] for k in c.motion]
        if c.levels:
            note["volumeDb"] = [list(k) for k in c.levels]
        return item(
            "Clip.2", c.name, source_range=span(m.first + c.source, c.end - c.start),
            metadata={"offcut": note} if note else {},
            media_references={"DEFAULT_MEDIA": media}, active_media_reference_key="DEFAULT_MEDIA",
        )  # fmt: skip

    def track(x: Track) -> dict[str, Any]:
        children, at = [], 0
        for c in x.clips:
            if c.start > at:
                children.append(item("Gap.1", "", source_range=span(0, c.start - at)))
            children.append(clip(c))
            at = c.end
        kind = "Video" if x.kind == "video" else "Audio"
        return item("Track.1", x.name, kind=kind, children=children)

    tracks = item("Stack.1", "tracks", children=[track(x) for x in (*t.video, *t.audio)])
    document = {
        "OTIO_SCHEMA": "Timeline.1", "name": t.name, "global_start_time": time(0),
        "metadata": {}, "tracks": tracks,
    }  # fmt: skip
    return json.dumps(document, indent=1, ensure_ascii=False).encode()
