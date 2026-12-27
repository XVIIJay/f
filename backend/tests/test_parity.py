"""The browser preview has its own copy of the segment rule. Both sides check the same file.

Regenerate after a deliberate change: OFFCUT_WRITE_FIXTURES=1 pytest tests/test_parity.py
"""

import json
import os
import random
from pathlib import Path

from offcut.compiler import compile_edl, parse_edl
from offcut.timebase import ticks_to_samples

from .test_compiler import TPF, cut, doc

FILE = Path(__file__).resolve().parents[2] / "fixtures" / "compiler-cases.json"


def cases() -> list[dict]:
    rng = random.Random(11)
    result = []
    for _ in range(25):
        edges = sorted(rng.sample(range(1001), 2 * rng.randint(0, 12)))
        ops = [
            cut(str(i), a, b, enabled=rng.random() > 0.25)
            for i, (a, b) in enumerate(zip(edges[::2], edges[1::2], strict=True))
        ]
        rng.shuffle(ops)
        plan = compile_edl(parse_edl(doc(*ops)))
        result.append(
            {
                "edl": doc(*ops),
                "segments": [[s.src_start, s.src_end, s.out_start] for s in plan.segments],
                "samples": [
                    [ticks_to_samples(s.src_start * TPF), ticks_to_samples(s.out_start * TPF)]
                    for s in plan.segments
                ],
            }
        )
    return result


def test_shared_cases_match_the_compiler() -> None:
    if os.environ.get("OFFCUT_WRITE_FIXTURES"):
        FILE.write_text(json.dumps(cases(), separators=(",", ":")) + "\n")
    assert json.loads(FILE.read_text()) == cases()
