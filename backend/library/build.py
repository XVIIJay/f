"""How the files in this folder were made. Not needed to run Offcut.

Usage: python library/build.py PACKS_DIR FONTS_DIR
PACKS_DIR holds the CC0 packs named below, unpacked, each in a folder with its page's name.
Rewrites sfx/, fonts/ and library.json.
"""

import hashlib
import json
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import numpy as np

from offcut.library import measure

HERE = Path(__file__).parent
RATE = 48_000
CC0 = {"name": "CC0 1.0", "url": "https://creativecommons.org/publicdomain/zero/1.0/"}
CC_BY = {"name": "CC BY 4.0", "url": "https://creativecommons.org/licenses/by/4.0/"}
OGA = "https://opengameart.org/content/"
BREAKS, SWISH, RPG, UI, SCIFI, JINGLES = (
    "75-cc0-breaking-falling-hit-sfx",
    "swishes-sound-pack",
    "50-rpg-sound-effects",
    "interface-sounds",
    "sci-fi-sounds",
    "85-short-music-jingles",
)
AUTHORS = {BREAKS: "rubberduck", SWISH: "artisticdude"}  # the others are by Kenney

# id, name, category, intensity 0 to 1, moods, pack, file
SOUNDS = [
    ("hit-wood", "Wooden thud", "impact", 0.5, "plain dry", BREAKS, "bfh1_wood_hit_02.ogg"),
    ("hit-wood-2", "Deep wooden knock", "impact", 0.4, "plain dry", BREAKS, "bfh1_wood_hit_01.ogg"),
    ("hit-dull", "Dull hit", "impact", 0.5, "dark", BREAKS, "bfh1_hit_02.ogg"),
    ("hit-solid", "Solid hit", "impact", 0.6, "plain", BREAKS, "bfh1_hit_06.ogg"),
    ("hit-low", "Low hit", "impact", 0.6, "dark", BREAKS, "bfh1_hit_07.ogg"),
    ("hit-metal", "Metal hit", "impact", 0.7, "epic hard", BREAKS, "bfh1_metal_hit_02.ogg"),
    ("glass", "Breaking glass", "impact", 0.8, "shock", BREAKS, "bfh1_glass_breaking_01.ogg"),
    ("slam-door", "Door slam", "impact", 0.6, "plain dry", RPG, "doorClose_2.ogg"),
    ("slam-metal", "Heavy metal slam", "impact", 0.8, "epic hard", SCIFI, "impactMetal_000.ogg"),
    ("explosion", "Explosion", "impact", 1.0, "epic action", SCIFI, "explosionCrunch_000.ogg"),
    ("explosion-2", "Rolling explosion", "impact", 1.0, "epic action", SCIFI,
     "explosionCrunch_003.ogg"),
    ("swish-1", "Short swish", "whoosh", 0.3, "plain light", SWISH, "swish-7.wav"),
    ("swish-2", "Soft swish", "whoosh", 0.3, "plain light", SWISH, "swish-9.wav"),
    ("swish-3", "Quick swish", "whoosh", 0.3, "plain light", SWISH, "swish-4.wav"),
    ("swish-4", "Tight swish", "whoosh", 0.25, "plain light", SWISH, "swish-10.wav"),
    ("page", "Page turn", "whoosh", 0.2, "calm paper", RPG, "bookFlip2.ogg"),
    ("chop", "Chop", "comedic", 0.5, "playful", RPG, "chop.ogg"),
    ("pot", "Pot clang", "comedic", 0.7, "playful slapstick", RPG, "metalPot1.ogg"),
    ("question", "Questioning tone", "comedic", 0.4, "playful doubt", UI, "question_001.ogg"),
    ("fail", "Low fail buzz", "comedic", 0.5, "playful failure", UI, "error_006.ogg"),
    ("scratch", "Scratch", "comedic", 0.5, "playful interruption", UI, "scratch_004.ogg"),
    ("click", "Click", "interface", 0.2, "plain", UI, "click_001.ogg"),
    ("switch", "Switch", "interface", 0.3, "plain", UI, "switch_002.ogg"),
    ("pluck", "Pluck", "interface", 0.2, "light", UI, "pluck_002.ogg"),
    ("confirm", "Confirmation", "interface", 0.3, "light success", UI, "confirmation_002.ogg"),
    ("drop", "Drop", "interface", 0.3, "light", UI, "drop_003.ogg"),
    ("bong", "Soft bong", "interface", 0.3, "calm", UI, "bong_001.ogg"),
    ("sting-1", "Band hit", "sting", 0.6, "bright", JINGLES, "jingles_HIT11.ogg"),
    ("sting-2", "Two band hits", "sting", 0.6, "bright", JINGLES, "jingles_HIT15.ogg"),
    ("sting-pizzicato", "Plucked strings", "sting", 0.4, "playful", JINGLES, "jingles_PIZZA10.ogg"),
    ("engine", "Low machine hum", "ambience", 0.4, "dark space", SCIFI, "spaceEngineLow_002.ogg"),
    ("computer", "Computer room", "ambience", 0.3, "technical", SCIFI, "computerNoise_002.ogg"),
]  # fmt: skip

# Moods the composer chooses from: calm, bright, driving, epic, playful, tense, sad, groove
MUSIC = [
    ("Voxel Revolution", 122, "bright groove", 0.7),
    ("Life of Riley", 102, "bright playful", 0.5),
    ("Pleasant Porridge", 119, "calm groove", 0.4),
    ("Floating Cities", 120, "calm sad", 0.3),
    ("Immersed", 64, "sad calm", 0.2),
    ("Exit the Premises", 128, "driving tense", 0.8),
    ("Rising Tide (faster)", 122, "driving", 0.7),
    ("Undaunted", 95, "epic driving", 0.8),
    ("Mischief Maker", 125, "playful", 0.6),
    ("I Can Feel it Coming", 94, "tense", 0.5),
    ("Funky Chunk", 115, "groove bright", 0.6),
]
INCOMPETECH = "https://incompetech.com/music/royalty-free/mp3-royaltyfree/"


def smooth(noise: np.ndarray, cutoff: np.ndarray) -> np.ndarray:
    """Noise through a two-pole low-pass whose cutoff moves."""
    out = np.zeros_like(noise)
    a = b = 0.0
    k = 1 - np.exp(-2 * np.pi * cutoff / RATE)
    for i, x in enumerate(noise):
        a += k[i] * (x - a)
        b += k[i] * (a - b)
        out[i] = b
    return out


def whoosh(seconds: float, low: float, high: float, seed: int, peak: float = 0.55) -> np.ndarray:
    n = int(seconds * RATE)
    t = np.linspace(0, 1, n)
    shape = np.where(t < peak, (t / peak) ** 2.2, ((1 - t) / (1 - peak)) ** 1.6)
    noise = np.random.default_rng(seed).normal(0, 1, (2, n))
    body = np.stack([smooth(c, low + (high - low) * shape) for c in noise])
    body -= np.stack([smooth(c, np.full(n, low * 0.6)) for c in body])
    pan = np.stack([np.cos(t * np.pi / 2), np.sin(t * np.pi / 2)]) * 1.3
    return np.asarray(body * shape * pan)


def riser(seconds: float, seed: int) -> np.ndarray:
    n = int(seconds * RATE)
    t = np.linspace(0, 1, n)
    noise = np.random.default_rng(seed).normal(0, 1, (2, n))
    air = np.stack([smooth(c, 200 + 7000 * t**2) for c in noise]) * 1.4
    phase = 2 * np.pi * np.cumsum(110 * 2 ** (2 * t**1.5)) / RATE
    tone = sum(np.sin(phase * k + k) / k for k in (1, 2, 3, 5)) * 0.25
    end = np.minimum(1, (1 - t) * seconds / 0.02)
    return np.asarray((air + tone) * t**2.2 * end)


def boom(seconds: float, start: float, stop: float, seed: int) -> np.ndarray:
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    phase = 2 * np.pi * np.cumsum(stop + (start - stop) * np.exp(-t * 14)) / RATE
    body = np.sin(phase) * np.exp(-t * 3.2 / seconds * 1.4)
    knock = smooth(np.random.default_rng(seed).normal(0, 1, n), np.full(n, 900.0))
    out = body + knock * np.exp(-t * 60) * 1.5
    return np.stack([out, out]) * np.minimum(1, t / 0.002) * np.minimum(1, (seconds - t) / 0.05)


def pop(low: float, high: float) -> np.ndarray:
    t = np.arange(int(0.12 * RATE)) / RATE
    phase = 2 * np.pi * np.cumsum(low + (high - low) * np.minimum(1, t / 0.05)) / RATE
    out = np.sin(phase) * np.exp(-t * 35) * np.minimum(1, t / 0.002)
    return np.stack([out, out])


def boing() -> np.ndarray:
    t = np.arange(int(0.7 * RATE)) / RATE
    wobble = 180 + 90 * np.sin(2 * np.pi * 13 * t) * np.exp(-t * 3) + 140 * t
    out = np.sin(2 * np.pi * np.cumsum(wobble) / RATE) * np.exp(-t * 4.5) * np.minimum(1, t / 0.003)
    return np.stack([out, out])


MADE = [
    ("whoosh-1", "Airy whoosh", "whoosh", 0.4, "plain", lambda: whoosh(0.55, 250, 5000, 1)),
    ("whoosh-2", "Low whoosh", "whoosh", 0.5, "dark", lambda: whoosh(0.8, 120, 1800, 2)),
    ("whoosh-3", "Fast whoosh", "whoosh", 0.5, "action", lambda: whoosh(0.35, 400, 8000, 3, 0.6)),
    ("whoosh-4", "Long whoosh", "whoosh", 0.6, "epic", lambda: whoosh(1.2, 150, 4000, 4, 0.7)),
    ("riser-1", "Two second riser", "riser", 0.7, "tense epic", lambda: riser(2.0, 5)),
    ("riser-2", "Short riser", "riser", 0.5, "tense", lambda: riser(1.1, 6)),
    ("riser-3", "Long riser", "riser", 0.8, "tense epic", lambda: riser(3.2, 7)),
    ("boom-1", "Deep boom", "impact", 0.9, "epic", lambda: boom(1.8, 150, 42, 8)),
    ("boom-2", "Short boom", "impact", 0.7, "epic plain", lambda: boom(0.8, 180, 55, 9)),
    ("sub-drop", "Falling bass", "impact", 0.8, "epic dark", lambda: boom(2.2, 260, 32, 10)),
    ("pop-1", "Pop", "comedic", 0.3, "playful light", lambda: pop(300, 900)),
    ("pop-2", "Bubble pop", "comedic", 0.3, "playful light", lambda: pop(500, 1400)),
    ("boing", "Boing", "comedic", 0.6, "playful slapstick", boing),
]


def read(path: Path) -> np.ndarray:
    cmd = ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "2", "-ar", str(RATE)]
    raw = subprocess.run([*cmd, "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T.copy()


def write(sound: np.ndarray, path: Path) -> None:
    """Peak at -3 dB, so levels in the mix mean the same for every sound."""
    sound = sound / np.abs(sound).max() * 10 ** (-3 / 20)
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-"]
    cmd += ["-c:a", "libvorbis", "-q:a", "6", "-fflags", "+bitexact", "-flags", "+bitexact"]
    raw = sound.T.astype(np.float32).tobytes()
    subprocess.run([*cmd, str(path)], input=raw, check=True)


def fonts(source: Path) -> None:
    from fontTools.ttLib import TTFont
    from fontTools.varLib import instancer

    for name in ("Poppins-SemiBold", "Poppins-Bold", "Bangers-Regular", "Baloo2-ExtraBold",
                 "Anton-Regular", "TitanOne-Regular", "LuckiestGuy-Regular"):  # fmt: skip
        (HERE / "fonts" / f"{name}.ttf").write_bytes((source / f"{name}.ttf").read_bytes())
    for name in ("NotoSans", "NotoSansArabic", "NotoSansHebrew"):
        font = TTFont(source / f"{name}.ttf")
        fixed = instancer.instantiateVariableFont(font, {"wght": 700, "wdth": 100})
        fixed.save(HERE / "fonts" / f"{name}-Bold.ttf")


def main() -> None:
    packs, font_dir = Path(sys.argv[1]), Path(sys.argv[2])
    items: list[dict[str, Any]] = []
    for id_, name, category, intensity, moods, pack, file in SOUNDS:
        found = next(p for p in sorted((packs / pack).rglob(file)) if "__MACOSX" not in str(p))
        write(read(found), HERE / "sfx" / f"{id_}.ogg")
        credit = {"author": AUTHORS.get(pack, "Kenney"), "source": OGA + pack, "licence": CC0}
        items.append(sound(id_, name, category, intensity, moods) | credit)
    for id_, name, category, intensity, moods, make in MADE:
        write(make(), HERE / "sfx" / f"{id_}.ogg")
        items.append(sound(id_, name, category, intensity, moods) | {
            "author": "Offcut", "source": "library/build.py", "licence": CC0})  # fmt: skip
    for title, bpm, moods, intensity in MUSIC:
        url = INCOMPETECH + urllib.parse.quote(f"{title}.mp3")
        path = packs / f"{title}.mp3"
        if not path.exists():
            with urllib.request.urlopen(url) as r:
                path.write_bytes(r.read())
        found = measure(read(path).T, "music", bpm)
        print(f"{title}: listed {bpm}, measured {found['bpm']}")
        id_ = "music-" + "".join(c if c.isalnum() else "-" for c in title.lower()).strip("-")
        sha = hashlib.sha256(path.read_bytes()).hexdigest()
        items.append({
            "id": id_, "category": "music", "moods": moods.split(), "intensity": intensity,
            "bpm": found.pop("bpm"), "url": url,
            "asset": {"id": id_, "kind": "music", "name": title, "sha256": sha} | found,
            "author": "Kevin MacLeod", "source": "https://incompetech.com", "licence": CC_BY,
            "attribution": f'"{title}" Kevin MacLeod (incompetech.com)\nLicensed under Creative '
                           "Commons: By Attribution 4.0 License\n"
                           "http://creativecommons.org/licenses/by/4.0/",
        })  # fmt: skip
    fonts(font_dir)
    (HERE / "library.json").write_text(json.dumps(items, indent=1) + "\n")


def sound(id_: str, name: str, category: str, intensity: float, moods: str) -> dict[str, Any]:
    path = HERE / "sfx" / f"{id_}.ogg"
    about = {"id": id_, "kind": "sound", "name": name}
    about["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    return {
        "id": id_, "category": category, "intensity": intensity, "moods": moods.split(),
        "file": f"sfx/{id_}.ogg", "asset": about | measure(read(path).T, "sound"),
    }  # fmt: skip


if __name__ == "__main__":
    main()
