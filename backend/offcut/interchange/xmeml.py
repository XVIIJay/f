"""Final Cut Pro 7 XML, which Premiere Pro opens.

Two units are easy to get wrong. A position is an offset in pixels divided by the size of the file,
not of the sequence. A keyframe is counted from the first frame of the file, not of the clip.
"""

import xml.etree.ElementTree as ET
from fractions import Fraction
from urllib.parse import quote

from .timeline import Clip, Media, Timeline, Track

LOUDEST = 3.98107  # the highest volume the format allows, +12 dB


def add(parent: ET.Element, tag: str, text: object = None, **attributes: str) -> ET.Element:
    child = ET.SubElement(parent, tag, attributes)
    if text is not None:
        child.text = str(text)
    return child


def number(value: float) -> str:
    return f"{value:.6f}".rstrip("0").rstrip(".") or "0"


def _rate(parent: ET.Element, rate: Fraction) -> None:
    r = add(parent, "rate")
    add(r, "timebase", round(rate))
    add(r, "ntsc", "TRUE" if rate.denominator != 1 else "FALSE")


def _timecode(parent: ET.Element, rate: Fraction, frame: int) -> None:
    t = add(parent, "timecode")
    _rate(t, rate)
    base = round(rate)
    s = frame // base
    add(t, "string", f"{s // 3600:02}:{s // 60 % 60:02}:{s % 60:02}:{frame % base:02}")
    add(t, "frame", frame)
    add(t, "displayformat", "NDF")


def _picture(parent: ET.Element, width: int, height: int, rate: Fraction) -> None:
    s = add(parent, "samplecharacteristics")
    _rate(s, rate)
    add(s, "width", width)
    add(s, "height", height)
    add(s, "pixelaspectratio", "square")
    add(s, "fielddominance", "none")


def _sound(parent: ET.Element) -> None:
    s = add(parent, "samplecharacteristics")
    add(s, "depth", 16)
    add(s, "samplerate", 48000)


def _filter(clip: ET.Element, name: str, id_: str, category: str, media: str) -> ET.Element:
    effect = add(add(clip, "filter"), "effect")
    add(effect, "name", name)
    add(effect, "effectid", id_)
    add(effect, "effectcategory", category)
    add(effect, "effecttype", category if media == "video" else "audiolevels")
    add(effect, "mediatype", media)
    return effect


class _Writer:
    def __init__(self, t: Timeline):
        self.t, self.described = t, set[str]()

    def file(self, parent: ET.Element, m: Media) -> None:
        f = add(parent, "file", id=f"file-{m.id}")
        if m.id in self.described:
            return
        self.described.add(m.id)
        add(f, "name", m.file.rsplit("/", 1)[-1])
        add(f, "pathurl", quote(m.file))
        _rate(f, self.t.rate)
        add(f, "duration", m.frames)
        if m.kind == "video":
            _timecode(f, self.t.rate, m.first)
        media = add(f, "media")
        if m.kind == "audio":
            sound = add(media, "audio")
            _sound(sound)
            add(sound, "channelcount", 2)
        else:
            video = add(media, "video")
            if m.kind == "image":
                add(video, "stillframe", "TRUE")
            _picture(video, m.width, m.height, self.t.rate)

    def head(self, track: ET.Element, id_: str, c: Clip) -> ET.Element:
        m = self.t.file(c.media)
        item = add(track, "clipitem", id=id_)
        add(item, "masterclipid", f"master-{m.id}")
        add(item, "name", c.name)
        add(item, "enabled", "TRUE")
        add(item, "duration", m.frames)
        _rate(item, self.t.rate)
        add(item, "start", c.start)
        add(item, "end", c.end)
        add(item, "in", c.source)
        add(item, "out", c.source + c.end - c.start)
        self.file(item, m)
        return item

    def motion(self, item: ET.Element, c: Clip, m: Media) -> None:
        if not c.motion or (len(c.motion) == 1 and c.motion[0] == type(c.motion[0])(0, 1, 0, 0)):
            return
        effect = _filter(item, "Basic Motion", "basic", "motion", "video")
        p = add(effect, "parameter")
        add(p, "parameterid", "scale")
        add(p, "name", "Scale")
        add(p, "valuemin", 0)
        add(p, "valuemax", 1000)
        add(p, "value", number(100 * c.motion[0].scale))
        centre = add(effect, "parameter")
        add(centre, "parameterid", "center")
        add(centre, "name", "Center")

        def place(parent: ET.Element, x: float, y: float) -> None:
            v = add(parent, "value")
            add(v, "horiz", number(x / m.width))
            add(v, "vert", number(y / m.height))

        place(centre, c.motion[0].x, c.motion[0].y)
        for k in c.motion if len(c.motion) > 1 else ():
            key = add(p, "keyframe")
            add(key, "when", c.source + k.at)
            add(key, "value", number(100 * k.scale))
            key = add(centre, "keyframe")
            add(key, "when", c.source + k.at)
            place(key, k.x, k.y)

    def levels(self, item: ET.Element, c: Clip) -> None:
        if not c.levels:
            return
        effect = _filter(item, "Audio Levels", "audiolevels", "audiolevels", "audio")
        p = add(effect, "parameter")
        add(p, "parameterid", "level")
        add(p, "name", "Level")
        add(p, "valuemin", 0)
        add(p, "valuemax", LOUDEST)
        gains = [(k, min(LOUDEST, 10 ** (db / 20))) for k, db in c.levels]
        add(p, "value", number(gains[0][1]))
        for k, gain in gains if len(gains) > 1 else ():
            key = add(p, "keyframe")
            add(key, "when", c.source + k)
            add(key, "value", number(gain))

    def write(self) -> bytes:
        t = self.t
        root = ET.Element("xmeml", version="4")
        seq = add(root, "sequence", id="sequence-1")
        add(seq, "name", t.name)
        add(seq, "duration", t.frames)
        _rate(seq, t.rate)
        media = add(seq, "media")
        video = add(media, "video")
        form = add(video, "format")
        _picture(form, t.width, t.height, t.rate)
        links: dict[int, list[tuple[str, str, int, int]]] = {}
        items: list[tuple[ET.Element, Clip]] = []

        def note(c: Clip, id_: str, kind: str, track: int, index: int, item: ET.Element) -> None:
            if c.link is not None:
                links.setdefault(c.link, []).append((id_, kind, track, index))
                items.append((item, c))

        for n, track in enumerate(t.video, 1):
            element = add(video, "track", **{"MZ.TrackName": track.name})
            for i, c in enumerate(track.clips, 1):
                id_ = f"v{n}-{i}"
                item = self.head(element, id_, c)
                self.motion(item, c, t.file(c.media))
                note(c, id_, "video", n, i, item)
        audio = add(media, "audio")
        add(audio, "numOutputChannels", 2)
        _sound(add(audio, "format"))
        outputs = add(audio, "outputs")
        for channel in (1, 2):
            group = add(outputs, "group")
            add(group, "index", channel)
            add(group, "numchannels", 1)
            add(group, "downmix", 0)
            add(add(group, "channel"), "index", channel)
        for n, track in enumerate(t.audio):
            self.stereo(audio, n, track, note)
        for item, c in items:
            for id_, kind, number_, index in links[c.link or 0]:
                link = add(item, "link")
                add(link, "linkclipref", id_)
                add(link, "mediatype", kind)
                add(link, "trackindex", number_)
                add(link, "clipindex", index)
        _timecode(seq, t.rate, 0)
        ET.indent(root)
        body: bytes = ET.tostring(root, encoding="utf-8")
        return b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n' + body + b"\n"

    def stereo(self, audio: ET.Element, n: int, track: Track, note: object) -> None:
        """The format has one channel on each track. Premiere joins the pairs again."""
        for channel in (0, 1):
            names = {
                "MZ.TrackName": track.name, "currentExplodedTrackIndex": str(channel),
                "totalExplodedTrackCount": "2", "premiereTrackType": "Stereo",
            }  # fmt: skip
            element = add(audio, "track", **names)
            for i, c in enumerate(track.clips, 1):
                id_ = f"a{n + 1}-{i}-{channel + 1}"
                item = self.head(element, id_, c)
                item.set("premiereChannelType", "stereo")
                source = add(item, "sourcetrack")
                add(source, "mediatype", "audio")
                add(source, "trackindex", channel + 1)
                self.levels(item, c)
                if c.link is None:
                    for side in (1, 2):
                        link = add(item, "link")
                        add(link, "linkclipref", f"a{n + 1}-{i}-{side}")
                        add(link, "mediatype", "audio")
                        add(link, "trackindex", 2 * n + side)
                        add(link, "clipindex", i)
                note(c, id_, "audio", 2 * n + channel + 1, i, item)  # type: ignore[operator]
            add(element, "outputchannelindex", channel + 1)


def write(t: Timeline) -> bytes:
    return _Writer(t).write()
