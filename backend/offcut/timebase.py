"""Integer time. One tick is 1/705,600,000 s, which divides every common frame and sample rate.

Nothing downstream of the EDL uses floating-point seconds for positions.
"""

from fractions import Fraction

TICKS_PER_SECOND = 705_600_000
AUDIO_RATE = 48_000
TICKS_PER_SAMPLE = TICKS_PER_SECOND // AUDIO_RATE  # 14,700 exactly

STANDARD_RATES = [
    Fraction(24000, 1001),
    Fraction(24),
    Fraction(25),
    Fraction(30000, 1001),
    Fraction(30),
    Fraction(48),
    Fraction(50),
    Fraction(60000, 1001),
    Fraction(60),
    Fraction(120),
]


def ticks_per_frame(rate: Fraction) -> int:
    ticks = Fraction(TICKS_PER_SECOND) / rate
    if ticks.denominator != 1:
        raise ValueError(f"frame rate {rate} is not representable in ticks")
    return ticks.numerator


def seconds_to_ticks(seconds: float | Fraction) -> int:
    return round(Fraction(seconds) * TICKS_PER_SECOND)


def ticks_to_seconds(ticks: int) -> float:
    return ticks / TICKS_PER_SECOND


def ticks_to_samples(ticks: int) -> int:
    """Nearest 48 kHz sample. Always convert absolute positions, never lengths, to avoid drift."""
    return (ticks + TICKS_PER_SAMPLE // 2) // TICKS_PER_SAMPLE


def ceil_to_frame(ticks: int, tpf: int) -> int:
    return -(-ticks // tpf) * tpf


def floor_to_frame(ticks: int, tpf: int) -> int:
    return ticks // tpf * tpf


def snap_rate(measured: Fraction, tolerance: float = 0.004) -> Fraction:
    """Standard rate if one is close, else a whole rate (15, 90...), else the nearest standard."""
    best = min(STANDARD_RATES, key=lambda r: abs(float(r - measured)))
    if abs(float(best - measured)) <= tolerance * float(best):
        return best
    whole = Fraction(round(measured))
    if whole >= 1 and abs(float(whole - measured)) <= tolerance * float(whole):
        if (Fraction(TICKS_PER_SECOND) / whole).denominator == 1:
            return whole
    return best
