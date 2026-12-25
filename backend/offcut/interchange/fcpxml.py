"""FCPXML, which DaVinci Resolve and Final Cut Pro open.

The recording is the main storyline. Everything else hangs on the piece of it that plays when it
begins, and its place is written in the time of that piece. Positions are per cent of the height.
"""

import bisect
import xml.etree.ElementTree as ET
from urllib.parse import quote

from .timeline import Clip, Media, Timeline
from .xmeml import add, number

ROLES = {
    "voice": "dialogue.Voice", "sounds": "effects.Sounds", "music": "music.Music",
    "footage": "video", "baked": "video.Baked effects", "captions": "titles.Captions",
    "titles": "titles.Titles",
}  # fmt: skip


def _params(parent: ET.Element, name: str, keys: list[tuple[str, str]]) -> None:
    animation = add(add(parent, "param", name=name), "keyframeAnimation")
    for time, value in keys:
        add(animation, "keyframe", time=time, value=value, interp="linear", curve="linear")


def write(t: Timeline) -> bytes:
    n, d = t.rate.numerator, t.rate.denominator

    def time(frames: int) -> str:
        return f"{frames * d}/{n}s" if frames else "0s"

    root = ET.Element("fcpxml", version="1.7")
    resources = add(root, "resources")
    shapes: dict[tuple[int, int, bool], str] = {}

    def form(width: int, height: int, still: bool = False) -> str:
        key = width, height, still
        if key not in shapes:
            shapes[key] = f"f{len(shapes) + 1}"
            size = {"width": str(width), "height": str(height)}
            if still:
                size["name"] = "FFVideoFormatRateUndefined"
            else:
                size["frameDuration"] = f"{d}/{n}s"
                size["colorSpace"] = "1-1-1 (Rec. 709)"
            add(resources, "format", id=shapes[key], **size)
        return shapes[key]

    main = form(t.width, t.height)
    ids = {m.id: f"r{i + 1}" for i, m in enumerate(t.media)}
    for m in t.media:
        what = {"id": ids[m.id], "name": m.name, "src": quote(m.file), "start": time(m.first)}
        if m.kind == "audio":
            what |= {"hasAudio": "1", "audioSources": "1", "audioChannels": "2"}
            what |= {"audioRate": "48000", "duration": time(m.frames)}
        else:
            still = m.kind == "image"
            what |= {"hasVideo": "1", "format": form(m.width, m.height, still)}
            what["duration"] = "0s" if still else time(m.frames)
        add(resources, "asset", **what)

    event = add(add(root, "library"), "event", name="Offcut")
    project = add(event, "project", name=t.name)
    sequence = add(
        project, "sequence", format=main, duration=time(t.frames), tcStart="0s", tcFormat="NDF",
        audioLayout="stereo", audioRate="48k",
    )  # fmt: skip
    spine = add(sequence, "spine")

    def element(parent: ET.Element, c: Clip, role: str, offset: int, lane: int) -> ET.Element:
        m = t.file(c.media)
        first = m.first + c.source
        what = {"ref": ids[m.id], "name": c.name, "offset": time(offset), "start": time(first)}
        what["duration"] = time(c.end - c.start)
        if lane:
            what["lane"] = str(lane)
        if m.kind == "image":
            clip = add(parent, "video", role=ROLES[role], **what)
        elif m.kind == "video":
            clip = add(parent, "asset-clip", videoRole=ROLES[role], srcEnable="video", **what)
        else:
            clip = add(parent, "asset-clip", audioRole=ROLES[role], **what)
        _motion(clip, c, m, first)
        if len(c.levels) == 1:
            add(clip, "adjust-volume", amount=f"{number(c.levels[0][1])}dB")
        elif c.levels:
            volume = add(clip, "adjust-volume", amount=f"{number(c.levels[0][1])}dB")
            keys = [(time(first + k), f"{number(db)}dB") for k, db in c.levels]
            _params(volume, "amount", keys)
        return clip

    def _motion(clip: ET.Element, c: Clip, m: Media, first: int) -> None:
        if not c.motion:
            return
        # The format measures from the file made to fit the frame.
        fit = min(t.width / m.width, t.height / m.height)

        def size(scale: float) -> str:
            return f"{number(scale / fit)} {number(scale / fit)}"

        def place(x: float, y: float) -> str:
            return f"{number(100 * x / t.height)} {number(-100 * y / t.height)}"

        k = c.motion[0]
        if len(c.motion) == 1 and size(k.scale) == "1 1" and place(k.x, k.y) == "0 0":
            return
        adjust = add(clip, "adjust-transform", position=place(k.x, k.y), scale=size(k.scale))
        if len(c.motion) > 1:
            at = [time(first + k.at) for k in c.motion]
            places = [place(k.x, k.y) for k in c.motion]
            _params(adjust, "position", list(zip(at, places, strict=True)))
            sizes = [size(k.scale) for k in c.motion]
            _params(adjust, "scale", list(zip(at, sizes, strict=True)))

    # The main storyline has no holes: a gap stands where only a finished clip plays.
    hosts: list[tuple[int, int, ET.Element]] = []  # place, time at its beginning, element
    at = 0
    footage = next((x for x in t.video if x.role == "footage"), None)

    def gap(a: int, b: int) -> None:
        if b > a:
            what = {"offset": time(a), "start": "0s", "duration": time(b - a)}
            hosts.append((a, 0, add(spine, "gap", name="Gap", **what)))

    for c in footage.clips if footage else ():
        gap(at, c.start)
        first = t.file(c.media).first + c.source
        hosts.append((c.start, first, element(spine, c, "footage", c.start, 0)))
        at = c.end
    gap(at, t.frames)

    starts = [h[0] for h in hosts]
    above = [x for x in t.video if x.role != "footage"]
    lanes = [
        *((i, x) for i, x in enumerate(above, 1)),
        *((-i, x) for i, x in enumerate(t.audio, 1)),
    ]
    for lane, track in lanes:
        for c in track.clips:
            place, first, host = hosts[max(0, bisect.bisect_right(starts, c.start) - 1)]
            element(host, c, track.role, first + c.start - place, lane)
    ET.indent(root)
    body: bytes = ET.tostring(root, encoding="utf-8")
    return b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n' + body + b"\n"
