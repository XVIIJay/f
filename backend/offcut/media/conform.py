"""The one place that turns source video into grid frames, shared by the proxy and the render."""

from .probe import Probe

# FFmpeg 6.1 x264 color option names. Unknown tags stay untagged rather than being guessed.
SDR_709 = ("bt709", "bt709", "bt709")


def grid_filters(p: Probe) -> str:
    """Input frames -> constant rate, one frame per grid position, starting at grid frame 0."""
    chain = []
    if p.phase_seconds:
        chain.append(f"setpts=PTS-({p.phase_seconds:.9f})/TB")
    chain.append(f"fps=fps={p.rate_num}/{p.rate_den}:start_time=0")
    # Covers a last frame that the decoder drops; callers always limit the frame count.
    chain.append("tpad=stop_mode=clone:stop=2")
    return ",".join(chain)


def picture_filters(p: Probe, width: int, height: int) -> str:
    chain = []
    if p.hdr:
        chain += [
            f"zscale=tin={p.color_transfer}:pin=bt2020:min=bt2020nc:t=linear:npl=100",
            "format=gbrpf32le",
            "zscale=p=bt709",
            "tonemap=hable:desat=0",
            "zscale=t=bt709:m=bt709:r=tv",
        ]
    scale = f"scale={width}:{height}:flags=bicubic"
    if p.full_range and not p.hdr:
        scale += ":in_range=full:out_range=tv"
    chain += [scale, "setsar=1", "format=yuv420p"]
    return ",".join(chain)


def color_args(p: Probe) -> list[str]:
    space, primaries, transfer = (
        SDR_709 if p.hdr else (p.color_space, p.color_primaries, p.color_transfer)
    )
    args = ["-color_range", "tv"]
    for flag, value in (
        ("-colorspace", space),
        ("-color_primaries", primaries),
        ("-color_trc", transfer),
    ):
        if value not in ("unknown", "reserved", "gbr"):
            args += [flag, value]
    return args
