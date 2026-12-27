"""Sounds, music and pictures: what comes with Offcut, what users add, and their licences.

Built-in sounds are stored with the code. Built-in music is listed with its address and checksum
and fetched the first time it is used.
"""

import hashlib
import io
import json
import subprocess
import tempfile
import urllib.request
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any, Literal

import numpy as np
import psycopg
from PIL import Image, UnidentifiedImageError

from . import db, storage
from .analysis.beats import RATE as BEAT_RATE
from .analysis.beats import find_beats
from .analysis.embed import Embedder
from .config import library_dir
from .edl import Asset
from .media.ffmpeg import MediaError
from .media.mix import SoundFile
from .timebase import AUDIO_RATE

AUDIO_FORMATS = "wav,mp3,flac,ogg,mov,aiff,matroska"
MAX_BYTES = 40 * 1024**2
MAX_SECONDS = 15 * 60
MAX_PICTURE = 2560
CATEGORIES = ("impact", "whoosh", "riser", "comedic", "interface", "ambience", "sting")
WINDOW = AUDIO_RATE // 20


def decode(path: Path, rate: int = AUDIO_RATE, channels: int = 2) -> np.ndarray:
    """Float samples, one row per moment. The file may come from anyone."""
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-protocol_whitelist", "file"]
    cmd += ["-format_whitelist", AUDIO_FORMATS, "-i", str(path), "-map", "0:a:0"]
    cmd += ["-t", str(MAX_SECONDS), "-ac", str(channels), "-ar", str(rate), "-f", "f32le", "-"]
    done = subprocess.run(cmd, capture_output=True)
    if done.returncode or not done.stdout:
        raise MediaError("this sound file could not be read")
    return np.frombuffer(done.stdout, np.float32).reshape(-1, channels)


def _rms(pcm: np.ndarray, window: int) -> np.ndarray:
    power = (pcm.astype(np.float64) ** 2).mean(axis=1)
    total = np.cumsum(np.concatenate([[0.0], power]))
    size = min(window, len(power))
    return np.asarray(np.sqrt(np.maximum(total[size:] - total[:-size], 0) / size))


def measure(
    pcm: np.ndarray, kind: Literal["sound", "music"], bpm: float | None = None
) -> dict[str, Any]:
    """Length, level, where a sound hits, and where the bars of a track start."""
    level = _rms(pcm, WINDOW)
    loud = float(level.max() if kind == "sound" else np.percentile(level, 70))
    found: dict[str, Any] = {
        "samples": len(pcm),
        "level_db": round(20 * np.log10(max(loud, 1e-4)), 1),
    }
    if kind == "sound":
        short = _rms(pcm, AUDIO_RATE // 200)
        found["transient"] = int(np.argmax(short >= 0.8 * short.max()))
    else:
        with tempfile.NamedTemporaryFile(suffix=".wav") as f:
            _write(pcm, Path(f.name), "wav")
            beats = find_beats(decode(Path(f.name), BEAT_RATE, 1)[:, 0], bpm)
        found["bars"] = [round(b * AUDIO_RATE) for b in beats.bars]
        found["bpm"] = beats.bpm
    return found


def _write(pcm: np.ndarray, path: Path, form: Literal["wav", "flac", "ogg"]) -> None:
    codec = {"wav": ["-c:a", "pcm_f32le"], "flac": ["-c:a", "flac", "-sample_fmt", "s16"],
             "ogg": ["-c:a", "libopus", "-b:a", "192k"]}[form]  # fmt: skip
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(AUDIO_RATE), "-ac", "2"]
    subprocess.run(
        [*cmd, "-i", "-", *codec, "-f", form, str(path)], input=pcm.tobytes(), check=True
    )


def store_sound(pcm: np.ndarray, kind: str, key: str) -> None:
    """Short sounds without loss, music in a form browsers decode to exactly the same length."""
    form: Literal["flac", "ogg"] = "flac" if kind == "sound" else "ogg"
    with tempfile.NamedTemporaryFile() as f:
        _write(pcm, Path(f.name), form)
        storage.upload(Path(f.name), key, f"audio/{form}")


# --- what comes with Offcut -------------------------------------------------------------------


def built_in() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = json.loads((library_dir() / "library.json").read_text())
    return items


def seed(owner_url: str) -> None:
    """Add or refresh the built-in rows and store the sounds. Safe to repeat."""
    from .analysis.embed import MiniLmEmbedder

    items = built_in()
    with psycopg.connect(owner_url) as conn:
        have = {r[0] for r in conn.execute("SELECT id FROM assets WHERE embedding IS NOT NULL")}
        fresh = [i for i in items if i["id"] not in have]
        try:
            vectors = MiniLmEmbedder().embed([describe(i) for i in fresh])
        except RuntimeError as exc:
            # Everything but search by meaning works without; the next start tries again.
            print(f"library: {exc}. Until then it is searched by name only.")
            fresh, vectors = [], np.zeros((0, 1))
        embedded = {
            i["id"]: "[" + ",".join(f"{x:.6f}" for x in v) + "]"
            for i, v in zip(fresh, vectors, strict=True)
        }
        for i in items:
            document = Asset.model_validate(i["asset"]).model_dump(mode="json", by_alias=True)
            conn.execute(
                "INSERT INTO assets (id, kind, name, category, moods, intensity, bpm, document, "
                "object_key, download_url, embedding) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO UPDATE "
                "SET name = EXCLUDED.name, category = EXCLUDED.category, moods = EXCLUDED.moods, "
                "intensity = EXCLUDED.intensity, bpm = EXCLUDED.bpm, document = EXCLUDED.document, "
                "object_key = EXCLUDED.object_key, download_url = EXCLUDED.download_url, "
                "embedding = coalesce(EXCLUDED.embedding, assets.embedding)",
                (i["id"], i["asset"]["kind"], i["asset"]["name"], i["category"], i["moods"],
                 i["intensity"], i.get("bpm"), db.Jsonb(document), object_key(i),
                 i.get("url"), embedded.get(i["id"])),
            )  # fmt: skip
            conn.execute(
                "INSERT INTO asset_licences (asset_id, licence, licence_url, author, source, "
                "attribution) VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (asset_id) DO UPDATE "
                "SET licence = EXCLUDED.licence, licence_url = EXCLUDED.licence_url, "
                "author = EXCLUDED.author, source = EXCLUDED.source, "
                "attribution = EXCLUDED.attribution",
                (i["id"], i["licence"]["name"], i["licence"]["url"], i["author"], i["source"],
                 i.get("attribution", "")),
            )  # fmt: skip
    for i in items:
        if "file" in i and not storage.exists(object_key(i)):
            store_sound(decode(library_dir() / i["file"]), "sound", object_key(i))


def describe_row(row: dict[str, Any]) -> str:
    return f"{row['name']}, {row['category']}, {' '.join(row['moods'])}"


def closeness(rows: Sequence[dict[str, Any]], embedder: Embedder, text: str) -> np.ndarray:
    """How near each asset's description is to `text` in meaning."""
    vectors = [np.fromstring(r["embedding"][1:-1], np.float32, sep=",") if r.get("embedding")
               else embedder.embed([describe_row(r)])[0] for r in rows]  # fmt: skip
    near: np.ndarray = np.stack(vectors) @ embedder.embed([text])[0]
    return near


def object_key(item: dict[str, Any]) -> str:
    return f"library/{item['asset']['sha256']}"


def describe(item: dict[str, Any]) -> str:
    return f"{item['asset']['name']}, {item['category']}, {' '.join(item['moods'])}"


# --- using them -------------------------------------------------------------------------------


def rows(conn: db.Conn, ids: Iterable[str] | None = None) -> list[dict[str, Any]]:
    """Assets this workspace can see, with licence and the user's mark."""
    query = (
        "SELECT a.*, a.workspace_id IS NULL AS built_in, l.licence, l.licence_url, l.author, "
        "l.source, l.attribution, m.mark FROM assets a JOIN asset_licences l ON l.asset_id = a.id "
        "LEFT JOIN asset_marks m ON m.asset_id = a.id"
    )
    if ids is None:
        return conn.execute(query + " ORDER BY a.kind, a.category, a.name").fetchall()
    return conn.execute(query + " WHERE a.id = ANY(%s)", (list(ids),)).fetchall()


def licence(row: dict[str, Any]) -> dict[str, Any]:
    keys = ("name", "kind", "author", "licence", "licence_url", "source", "attribution")
    return {k: row[k] for k in keys}


def ensure(row: dict[str, Any]) -> str:
    """The stored file of an asset. Built-in music is fetched now if this is its first use."""
    key = str(row["object_key"])
    if storage.exists(key):
        return key
    if not row["download_url"]:
        raise MediaError(f"the file of {row['name']!r} is missing; run the migration again")
    request = urllib.request.Request(row["download_url"], headers={"User-Agent": "Offcut"})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            data = response.read(MAX_BYTES)
    except OSError as exc:
        raise MediaError(
            f"the music {row['name']!r} could not be downloaded; check the connection or choose "
            "your own track"
        ) from exc
    if hashlib.sha256(data).hexdigest() != row["document"]["sha256"]:
        raise MediaError(f"the music {row['name']!r} has changed at its source; choose another one")
    with tempfile.NamedTemporaryFile() as f:
        Path(f.name).write_bytes(data)
        store_sound(decode(Path(f.name)), row["kind"], key)
    return key


def load_sounds(conn: db.Conn, assets: Sequence[Asset], used: set[str]) -> dict[str, SoundFile]:
    known = {a.id: a for a in assets}
    files = {}
    for row in rows(conn, used):
        with storage.local_copy(ensure(row)) as path:
            files[row["id"]] = SoundFile(known[row["id"]], decode(path))
    if missing := used - files.keys():
        raise MediaError(f"{len(missing)} sounds in this edit were deleted from the library")
    return files


def import_file(
    path: Path, kind: Literal["sound", "music", "picture"], name: str, key: str, id_: str
) -> tuple[Asset, float | None]:
    """Check a user's file, bring it into one form and store it."""
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if kind == "picture":
        try:
            with Image.open(path, formats=["PNG", "JPEG", "WEBP"]) as opened:
                if opened.width * opened.height > 60_000_000:
                    raise MediaError("this picture is too large; the limit is 60 megapixels")
                image = opened.convert("RGBA")
                image.thumbnail((MAX_PICTURE, MAX_PICTURE))
        except (UnidentifiedImageError, OSError) as exc:
            raise MediaError("this picture could not be read; use PNG, JPEG or WebP") from exc
        out = io.BytesIO()
        image.save(out, "PNG")
        storage.upload_bytes(out.getvalue(), key, "image/png")
        return Asset(
            id=id_, kind=kind, name=name, sha256=digest, width=image.width, height=image.height
        ), None
    pcm = decode(path)
    if len(pcm) < AUDIO_RATE // 50 or float(np.abs(pcm).max()) < 1e-3:
        raise MediaError("this sound file is empty or silent")
    if kind == "sound" and len(pcm) > 60 * AUDIO_RATE:
        raise MediaError("sound effects can be up to 60 seconds long; add longer files as music")
    store_sound(pcm, kind, key)
    found = measure(pcm, kind)
    bpm = found.pop("bpm", None)
    return Asset(id=id_, kind=kind, name=name, sha256=digest, **found), bpm or None
