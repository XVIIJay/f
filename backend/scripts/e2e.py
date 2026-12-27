"""Drive the running stack through its public API, as the browser does, and time each step.

Usage: python scripts/e2e.py VIDEO [--pacing natural] [--out result.mp4]
Stops the upload partway and resumes it, to prove resuming works.
"""

import argparse
import hashlib
import json
import os
import time
from pathlib import Path
from typing import Any

import httpx

API = os.environ.get("OFFCUT_API_URL", "http://localhost:8000")
api = httpx.Client(
    base_url=API, headers={"Authorization": f"Bearer {os.environ['OFFCUT_API_TOKEN']}"}, timeout=60
)


def call(method: str, path: str, **kw: Any) -> Any:
    response = api.request(method, path, **kw)
    if response.is_error:
        raise SystemExit(f"{method} {path}: {response.status_code} {response.text}")
    return response.json()


def upload(path: Path, project: str) -> tuple[str, dict[str, Any]]:
    size = path.stat().st_size
    source = call(
        "POST",
        "/sources/upload-session",
        json={"projectId": project, "filename": path.name, "sizeBytes": size},
    )
    part_size, sid = source["partSize"], source["id"]
    count = -(-size // part_size)
    hashes = []

    def send(numbers: list[int]) -> None:
        for n in numbers:
            url = call("POST", f"/sources/{sid}/part-urls", json={"numbers": [n]})[str(n)]
            f.seek((n - 1) * part_size)
            httpx.put(url, content=f.read(part_size), timeout=120).raise_for_status()

    with path.open("rb") as f:
        while block := f.read(part_size):
            hashes.append(hashlib.sha256(block).hexdigest())
        send(list(range(1, count // 2 + 1)))
        if count > 1:
            early = api.post(f"/sources/{sid}/complete", json={"partSha256": hashes})
            assert early.status_code == 409, "completing half an upload must be refused"
        have = {p["number"] for p in call("GET", f"/sources/{sid}/parts")["parts"]}
        print(f"  resuming: storage already has {len(have)} of {count} parts")
        send([n for n in range(1, count + 1) if n not in have])
    return sid, call("POST", f"/sources/{sid}/complete", json={"partSha256": hashes})


def follow(job: dict[str, Any], until_ready: str | None = None) -> dict[str, float]:
    """Read the SSE stream to the end. Returns seconds from start until each stage finished."""
    started, seen = time.monotonic(), {}
    with api.stream("GET", f"/jobs/{job['id']}/events", timeout=None) as stream:
        for line in stream.iter_lines():
            if not line.startswith("data: "):
                continue
            state = json.loads(line[6:])
            for name, fraction in state["stages"].items():
                if fraction >= 1 and name not in seen:
                    seen[name] = time.monotonic() - started
                    print(f"  {seen[name]:6.1f}s  {name}", flush=True)
            if state["status"] == "failed":
                raise SystemExit(f"job failed: {state['error']}")
    seen["total"] = time.monotonic() - started
    return seen


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("video", type=Path)
    parser.add_argument("--pacing", default="natural")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()

    project = call("POST", "/projects", json={"name": args.video.stem})["id"]
    print("upload")
    t = time.monotonic()
    sid, job = upload(args.video, project)
    print(f"  {time.monotonic() - t:6.1f}s  total")
    print("ingest")
    follow(job)
    print("edit")
    job = call(
        "POST",
        f"/projects/{project}/edits",
        json={"sourceId": sid, "pacing": args.pacing, "render": True},
    )
    follow(job)
    edl = call("GET", f"/edls/{call('GET', '/jobs/' + job['id'])['edlId']}")
    render = edl["renders"][0]
    source = edl["edl"]["sources"][0]
    rate = source["frameRate"]["num"] / source["frameRate"]["den"]
    print(f"result: {len(edl['edl']['ops'])} cuts, {source['durationFrames'] / rate:.1f}s -> "
          f"{render['report']['expectedSeconds']:.1f}s, ok={render['report']['ok']}")  # fmt: skip
    for c in render["report"]["checks"]:
        print(f"  {'pass' if c['passed'] else c['level'].upper():7} {c['name']}: {c['detail']}")
    print(json.dumps({"project": project, "source": sid, "edl": edl["id"]}))
    if args.out:
        with httpx.stream("GET", render["downloadUrl"]) as r:
            r.raise_for_status()
            with args.out.open("wb") as f:
                for block in r.iter_bytes():
                    f.write(block)


if __name__ == "__main__":
    main()
