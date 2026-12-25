"""Where on the picture there is room for text."""

from ..compiler import is_kept
from ..media.look import edges, panes_at
from .events import Scene


def _reframed(
    s: Scene, a: int, b: int, areas: dict[str, tuple[float, float]]
) -> dict[str, float]:
    """The same as _taken, where the picture is arranged in another shape."""
    plan, p = s.plan, s.places
    count, hits = 0, dict.fromkeys(areas, 0)
    for f in range(a, b, max(1, round(p.interval * s.fps))):
        out = plan.output(f)
        layer = next(
            (x for x in plan.layers if x.type == "reframe" and x.start <= out < x.end), None
        )
        faces = p.faces[min(len(p.faces) - 1, round(f / s.fps / p.interval))] if p.faces else []
        if layer is None or not is_kept(plan.segments, f):
            continue
        count += 1
        spans = [
            (pane.to[1] + (y - pane.of[1]) / pane.of[3] * pane.to[3], h / pane.of[3] * pane.to[3])
            for pane in panes_at(layer.params, out - layer.start)
            for x, y, w, h in faces
            if not pane.soft and pane.of[0] < x + w / 2 < pane.of[0] + pane.of[2]
        ]
        for name, (top, bottom) in areas.items():
            hits[name] += any(y < bottom and y + h > top for y, h in spans)
    return {name: n / max(1, count) for name, n in hits.items()}


def _taken(
    s: Scene, a: int, b: int, areas: dict[str, tuple[float, float]], fixed: bool
) -> dict[str, float]:
    """How much of each area is taken by faces, or by fixed displays."""
    if any(x.type == "reframe" for x in s.plan.layers):
        return _reframed(s, a, b, areas)
    p = s.places
    lo = int(a / s.fps / p.interval)
    samples = p.faces[lo : int(b / s.fps / p.interval) + 2]
    taken = {}
    for name, (top, bottom) in areas.items():
        faces = sum(
            any(y < bottom and y + h > top and x < 0.85 and x + w > 0.15 for x, y, w, h in f)
            for f in samples
        )
        shown = fixed and any(
            top * 9 < r + 0.7 and bottom * 9 > r + 0.3 and 3 <= c <= 12 for c, r in p.fixed
        )
        taken[name] = faces / max(1, len(samples)) + shown
    return taken


def caption_places(s: Scene, a: int, b: int) -> dict[str, float]:
    if any(x.type == "reframe" for x in s.plan.layers):
        low, high = edges(s.plan.height / s.plan.width)
        areas = {"bottom": (high - 0.13, high), "top": (low, low + 0.13), "middle": (0.44, 0.56)}
        return _taken(s, a, b, areas, False)
    return _taken(s, a, b, {"bottom": (0.78, 0.92), "top": (0.07, 0.21)}, True)


def big_places(s: Scene, a: int, b: int) -> dict[str, float]:
    """The same for big words, best place first. They leave the usual place of captions free, and
    the top too when captions go there."""
    low, high = edges(s.plan.height / s.plan.width)
    areas = {"middle": (0.3, 0.6), "bottom": (high - 0.48, high - 0.18), "top": (low, low + 0.3)}
    if caption_places(s, a, b)["bottom"] > 0.3:
        del areas["top"]
    return _taken(s, a, b, areas, False)
