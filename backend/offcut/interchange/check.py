"""Reads the written projects back and compares them with the edit.

This is a second reading of each format, not the writers' own numbers: places come from the files.
"""

import json
import xml.etree.ElementTree as ET
from collections.abc import Mapping
from fractions import Fraction
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from ..compiler import RenderPlan
from .timeline import Timeline

Row = tuple[int, int, int, str]  # start, end, first frame of the file, file
Tracks = dict[str, list[list[Row]]]


def _text(e: ET.Element, path: str) -> str:
    found = e.findtext(path)
    if found is None:
        raise ValueError(f"{path} is missing")
    return found


def read_xmeml(data: bytes) -> Tracks:
    root = ET.fromstring(data)
    files = {
        f.attrib["id"]: unquote(_text(f, "pathurl")) for f in root.iter("file") if len(f)
    }  # fmt: skip
    result: Tracks = {"video": [], "audio": []}
    for kind in result:
        for track in root.findall(f"sequence/media/{kind}/track"):
            if track.get("currentExplodedTrackIndex") == "1":
                continue  # the right channel of the track before
            rows = []
            for c in track.findall("clipitem"):
                file = c.find("file")
                assert file is not None
                a, b, first, last = (int(_text(c, k)) for k in ("start", "end", "in", "out"))
                if last - first != b - a:
                    raise ValueError(f"{_text(c, 'name')} is stretched")
                rows.append((a, b, first, files[file.attrib["id"]]))
            result[kind].append(rows)
    return result


def read_fcpxml(data: bytes) -> Tracks:
    root = ET.fromstring(data)
    forms = {f.attrib["id"]: f for f in root.iter("format")}
    sequence = next(root.iter("sequence"))
    rate = 1 / _seconds(forms[sequence.attrib["format"]].attrib["frameDuration"])

    def frames(e: ET.Element, name: str) -> int:
        value = _seconds(e.get(name, "0s")) * rate
        if value.denominator != 1:
            raise ValueError(f"{e.get('name')}: {name} is between two frames")
        return int(value)

    assets = {a.attrib["id"]: a for a in root.iter("asset")}
    lanes: dict[int, list[Row]] = {}

    def visit(e: ET.Element, outer: int) -> None:
        """`outer` is what to add to a time inside the parent to get the time of the sequence."""
        start = outer + frames(e, "offset")
        first = frames(e, "start")
        if ref := e.get("ref"):
            a = assets[ref]
            row = start, start + frames(e, "duration"), first - frames(a, "start"), unquote(
                a.attrib["src"]
            )  # fmt: skip
            lanes.setdefault(int(e.get("lane", "0")), []).append(row)
        for child in e:
            if child.tag in ("asset-clip", "video"):
                visit(child, start - first)

    spine = sequence.find("spine")
    for e in spine if spine is not None else ():
        visit(e, 0)
    return {
        "video": [sorted(lanes[k]) for k in sorted(lanes) if k >= 0],
        "audio": [sorted(lanes[k]) for k in sorted(lanes, reverse=True) if k < 0],
    }


def _seconds(text: str) -> Fraction:
    return Fraction(text.removesuffix("s"))


def read_otio(data: bytes) -> Tracks:
    result: Tracks = {"video": [], "audio": []}
    for track in json.loads(data)["tracks"]["children"]:
        at, rows = 0, []
        for c in track["children"]:
            span = c["source_range"]
            length = round(span["duration"]["value"])
            if c["OTIO_SCHEMA"].startswith("Clip"):
                media = c["media_references"][c["active_media_reference_key"]]
                first = (
                    span["start_time"]["value"] - media["available_range"]["start_time"]["value"]
                )
                rows.append((at, at + length, round(first), unquote(media["target_url"])))
            at += length
        result[track["kind"].lower()].append(rows)
    return result


READERS = {"premiere": read_xmeml, "resolve": read_fcpxml, "otio": read_otio}
NAMES = {"premiere": "Premiere project", "resolve": "Resolve project", "otio": "OTIO project"}


def compare(
    plan: RenderPlan, t: Timeline, projects: Mapping[str, Path], folder: Path, missing: set[str]
) -> list[dict[str, Any]]:
    # Cuts are compared with the compiled edit itself.
    kept = [(s.out_start, s.out_end, s.src_start) for s in plan.segments if s.plain]
    wanted: Tracks = {
        kind: [[(c.start, c.end, c.source, t.file(c.media).file) for c in x.clips] for x in tracks]
        for kind, tracks in (("video", t.video), ("audio", t.audio))
    }  # fmt: skip
    checks = []
    for name, path in projects.items():
        problems = []
        try:
            found = READERS[name](path.read_bytes())
        except (ValueError, KeyError, ET.ParseError) as exc:
            checks.append(_result(NAMES[name], False, f"cannot be read back ({exc})"))
            continue
        footage = [r[:3] for r in found["video"][0]] if kept and found["video"] else []
        if footage != kept:
            problems.append(f"{len(footage)} pieces of the recording instead of {len(kept)}")
        for kind, tracks in wanted.items():
            if found[kind] != tracks:
                problems.append(f"{kind} clips are not where the edit has them")
        used = {r[3] for tracks in found.values() for rows in tracks for r in rows}
        lost = sorted(f for f in used - missing if not (folder / f).is_file())
        if lost:
            problems.append(f"files are missing: {', '.join(lost[:3])}")
        clips = sum(len(rows) for tracks in found.values() for rows in tracks)
        detail = "; ".join(problems) or f"{clips} clips in the right places, {len(used)} files"
        checks.append(_result(NAMES[name], not problems, detail))
    return checks


def _result(name: str, passed: bool, detail: str) -> dict[str, Any]:
    return {"name": name, "passed": passed, "detail": detail}
