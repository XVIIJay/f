"""Tests against the real services. Run: source scripts/dev-env.sh && pytest -m stack

Starts its own API and worker, on their own task queues, so a development worker cannot interfere.
"""

import hashlib
import json
import os
import socket
import subprocess
import sys
import time
from collections.abc import Iterator
from fractions import Fraction
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx
import pytest

from .media_factory import make_video

pytestmark = [
    pytest.mark.stack,
    pytest.mark.skipif(
        "OFFCUT_DATABASE_OWNER_URL" not in os.environ, reason="compose services not configured"
    ),
]


@pytest.fixture(scope="module")
def server(tmp_path_factory: pytest.TempPathFactory) -> Iterator[str]:
    from offcut.library import seed
    from offcut.migrate import migrate
    from offcut.storage import ensure_bucket

    migrate(os.environ["OFFCUT_DATABASE_OWNER_URL"], os.environ["OFFCUT_DATABASE_URL"])
    ensure_bucket()
    seed(os.environ["OFFCUT_DATABASE_OWNER_URL"])
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = {
        **os.environ,
        "OFFCUT_WORK_DIR": str(tmp_path_factory.mktemp("work")),
        "OFFCUT_QUEUE_PREFIX": f"test-{uuid4().hex[:8]}",
        "OFFCUT_PLANNER": "rules",
    }
    api = [sys.executable, "-m", "uvicorn", "offcut.api:app", "--port", str(port)]
    processes = [
        subprocess.Popen(cmd, env=env) for cmd in (api, [sys.executable, "-m", "offcut.worker"])
    ]
    url = f"http://127.0.0.1:{port}"
    try:
        for _ in range(100):
            try:
                httpx.get(f"{url}/health")
                break
            except httpx.TransportError:
                time.sleep(0.2)
        yield url
    finally:
        for p in processes:
            p.terminate()
        for p in processes:
            p.wait(20)


def client(server: str) -> httpx.Client:
    from offcut.migrate import add_workspace

    token = f"test-{uuid4().hex}"
    add_workspace(os.environ["OFFCUT_DATABASE_OWNER_URL"], "test", token)
    return httpx.Client(base_url=server, headers={"Authorization": f"Bearer {token}"}, timeout=30)


def upload(
    c: httpx.Client, data: bytes, hashes: list[str] | None = None
) -> tuple[str, dict[str, Any]]:
    project = c.post("/projects", json={"name": "Test"}).json()["id"]
    source = c.post(
        "/sources/upload-session",
        json={"projectId": project, "filename": "a.mp4", "sizeBytes": len(data)},
    ).json()
    size = source["partSize"]
    parts = [data[i : i + size] for i in range(0, len(data), size)]
    numbers = list(range(1, len(parts) + 1))
    urls = c.post(f"/sources/{source['id']}/part-urls", json={"numbers": numbers}).json()
    for n, part in enumerate(parts, start=1):
        httpx.put(urls[str(n)], content=part, timeout=60).raise_for_status()
    hashes = hashes or [hashlib.sha256(p).hexdigest() for p in parts]
    done = c.post(f"/sources/{source['id']}/complete", json={"partSha256": hashes})
    assert done.status_code == 202, done.text
    return project, {**done.json(), "source": source["id"]}


def wait(c: httpx.Client, job_id: str) -> dict[str, Any]:
    for _ in range(300):
        job: dict[str, Any] = c.get(f"/jobs/{job_id}").json()
        if job["status"] != "running":
            return job
        time.sleep(0.3)
    raise AssertionError(f"job did not finish: {job}")


def test_upload_to_finished_video_and_cached_rerender(server: str, tmp_path: Path) -> None:
    c = client(server)
    video = make_video(tmp_path / "a.mp4", Fraction(30), 65).read_bytes()
    project, job = upload(c, video)
    done = wait(c, job["id"])
    assert done["status"] == "succeeded", done
    body = {"sourceId": job["source"], "pacing": "fast", "render": True}
    edit = wait(c, c.post(f"/projects/{project}/edits", json=body).json()["id"])
    assert edit["status"] == "succeeded", edit
    result = c.get(f"/edls/{edit['edlId']}").json()
    ops = result["edl"]["ops"]
    # The clip is a tone every second with 0.9 s of silence between.
    assert len(ops) > 50 and all(o["reason"] and o["createdBy"] == "ai" for o in ops)
    first = result["renders"][0]
    assert first["report"]["ok"]
    assert httpx.get(first["url"]).content[4:8] == b"ftyp"

    started = time.monotonic()
    again = wait(c, c.post(f"/edls/{edit['edlId']}/render").json()["id"])
    assert again["status"] == "succeeded" and time.monotonic() - started < 15

    # A second project may not be used to reach this source, and versions count up.
    other = c.post("/projects", json={"name": "Other"}).json()["id"]
    assert c.post(f"/projects/{other}/edits", json=body).status_code == 404
    second = wait(c, c.post(f"/projects/{project}/edits", json=body).json()["id"])
    document = c.get(f"/edls/{second['edlId']}").json()["edl"]
    assert (document["version"], document["parentVersion"]) == (2, 1)


def test_video_without_sound_is_kept_whole(server: str, tmp_path: Path) -> None:
    c = client(server)
    video = make_video(tmp_path / "a.mp4", Fraction(30), 4, audio=False).read_bytes()
    project, job = upload(c, video)
    assert wait(c, job["id"])["status"] == "succeeded"
    created = c.post(
        f"/projects/{project}/edits", json={"sourceId": job["source"], "render": True}
    ).json()
    edit = wait(c, created["id"])
    assert edit["status"] == "succeeded", edit
    assert c.get(f"/edls/{edit['edlId']}").json()["edl"]["ops"] == []


def test_versions_undo_branch_and_locked_recut(server: str, tmp_path: Path) -> None:
    c = client(server)
    project, job = upload(c, make_video(tmp_path / "a.mp4", Fraction(30), 6).read_bytes())
    assert wait(c, job["id"])["status"] == "succeeded"
    body = {"sourceId": job["source"], "pacing": "fast"}
    first = wait(c, c.post(f"/projects/{project}/edits", json=body).json()["id"])["edlId"]
    before = c.get(f"/edls/{first}").json()
    assert before["renders"] == []  # editing does not wait for a render
    op = {**before["edl"]["ops"][2], "enabled": False}
    change = {"label": "Kept a pause", "ops": [{"action": "put", "id": op["id"], "op": op}]}
    second = c.patch(f"/edls/{first}/ops", json=change).json()
    assert second["edl"]["version"] == 2
    assert c.patch(f"/edls/{first}/ops", json=change).status_code == 409  # no longer open

    # Undo, then a different change: the first line of work survives beside it.
    assert c.post(f"/projects/{project}/head", json={"edlId": first}).status_code == 200
    third = c.patch(f"/edls/{first}/ops", json={"label": "Mute", "mutedAudioTracks": [0]}).json()
    assert third["edl"]["parentVersion"] == 1
    branch = c.post(f"/edls/{second['id']}/branch", json={"name": "Shorter"})
    assert branch.status_code == 201
    again = c.post(f"/edls/{second['id']}/branch", json={"name": "Shorter"})
    assert again.status_code == 409

    recut = wait(c, c.post(f"/projects/{project}/edits", json=body).json()["id"])["edlId"]
    ops = {o["id"]: o for o in c.get(f"/edls/{recut}").json()["edl"]["ops"]}
    assert ops[op["id"]]["enabled"] is False and ops[op["id"]]["locked"]
    view = c.get(f"/projects/{project}").json()
    assert view["headEdlId"] == recut and view["edls"][-1]["branch"] == "Shorter"
    delta = c.get(f"/edls/{first}/compare/{second['id']}").json()
    assert len(delta["changed"]) == 1 and delta["secondsAfter"] > delta["secondsBefore"]
    bad = {"label": "x", "ops": [{"action": "delete", "id": "nope"}]}
    refused = c.patch(f"/edls/{recut}/ops", json=bad)
    assert refused.status_code == 422
    assert refused.json()["detail"]["issues"][0]["code"] == "UNKNOWN_OP"
    other = client(server)
    assert other.patch(f"/edls/{recut}/ops", json=change).status_code == 404


def test_plan_changes_nothing_until_it_is_run_and_stays_in_its_scope(
    server: str, tmp_path: Path
) -> None:
    c = client(server)
    project, job = upload(c, make_video(tmp_path / "a.mp4", Fraction(30), 12).read_bytes())
    # A request can come before the preview copy is finished. The plan then waits for it.
    while c.get(f"/projects/{project}").json()["sources"][0]["status"] != "ready":
        time.sleep(0.1)
    ticks = 705_600_000

    def plan(**body: Any) -> dict[str, Any]:
        body = {"sourceId": job["source"], "request": "make it fast", **body}
        started = c.post(f"/projects/{project}/plan", json=body)
        assert started.status_code == 202, started.text
        done = wait(c, started.json()["id"])
        assert done["status"] == "succeeded", done
        plans: list[dict[str, Any]] = c.get(f"/projects/{project}/plans").json()
        assert plans[-1]["id"] == done["planId"]
        return plans[-1]

    first = plan()
    assert first["planner"] == "rules" and "simple rules" in first["note"]
    assert c.get(f"/projects/{project}").json()["headEdlId"] is None
    ran = c.post(f"/plans/{first['id']}/run", json={}).json()
    edl = ran["edl"]
    assert edl["brief"]["pacing"] == "fast" and edl["brief"]["planId"] == first["id"]
    assert len(edl["ops"]) >= first["directions"][0]["cuts"] > 5

    # Relax two seconds in the middle: every other op must be byte for byte the same.
    span = {"startTick": 4 * ticks, "endTick": 6 * ticks}
    scoped = plan(request="more relaxed", target={"kind": "ranges", "ranges": [span]})
    after = c.post(f"/plans/{scoped['id']}/run", json={}).json()["edl"]
    outside = [
        [
            o
            for o in e["ops"]
            if o["endTick"] <= span["startTick"] or o["startTick"] >= span["endTick"]
        ]
        for e in (edl, after)
    ]
    assert outside[0] == outside[1] and len(after["ops"]) < len(edl["ops"])
    assert after["brief"] == edl["brief"]

    three = plan(request="ideas", directions=3)
    assert len(three["directions"]) == 3
    assert c.post(f"/plans/{first['id']}/run", json={"direction": 1}).status_code == 404

    op = after["ops"][0]
    head = c.get(f"/projects/{project}").json()["headEdlId"]
    options = c.get(f"/edls/{head}/ops/{op['id']}/alternatives").json()
    keep = next(o for o in options if o["name"] == "Keep it")
    assert c.patch(f"/edls/{head}/ops", json={"label": "x", "ops": keep["ops"]}).status_code == 201

    empty = {"sourceId": job["source"], "request": "x", "target": {"kind": "ranges"}}
    assert c.post(f"/projects/{project}/plan", json=empty).status_code == 422
    stranger = client(server)
    assert stranger.post(f"/plans/{first['id']}/run", json={}).status_code == 404
    assert stranger.get(f"/projects/{project}/plans").status_code == 404


def test_voice_note_is_read_and_deleted(server: str, tmp_path: Path) -> None:
    from offcut.config import settings
    from offcut.storage import s3

    def notes() -> int:
        found = s3().list_objects_v2(Bucket=settings().s3_bucket)
        return sum("/notes/" in o["Key"] for o in found.get("Contents", []))

    before = notes()
    quiet = tmp_path / "n.webm"
    make = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "2"]
    subprocess.run([*make, "-c:a", "libopus", str(quiet)], check=True)
    c = client(server)
    assert c.post("/speech", content=quiet.read_bytes()).json() == {"text": ""}
    assert c.post("/speech", content=b"not sound").status_code == 422
    assert c.post("/speech", content=b"").status_code == 422
    assert notes() == before


def test_failures_reach_the_user_with_a_reason(server: str, tmp_path: Path) -> None:
    c = client(server)
    _, job = upload(c, b"this is not a video" * 1000)
    failed = wait(c, job["id"])
    assert failed["status"] == "failed" and failed["error"]
    video = make_video(tmp_path / "a.mp4", Fraction(30), 2).read_bytes()
    project, job = upload(c, video, hashes=["0" * 64])
    failed = wait(c, job["id"])
    assert failed["status"] == "failed" and "part 1 was damaged" in failed["error"]
    refused = c.post(f"/projects/{project}/edits", json={"sourceId": job["source"]})
    assert refused.status_code == 409


def test_workspaces_cannot_see_each_other(server: str) -> None:
    a, b = client(server), client(server)
    project = a.post("/projects", json={"name": "Secret"}).json()["id"]
    assert a.get(f"/projects/{project}").status_code == 200
    assert b.get(f"/projects/{project}").status_code == 404
    assert b.get("/projects").json() == []
    stolen = {"projectId": project, "filename": "x.mp4", "sizeBytes": 5}
    assert b.post("/sources/upload-session", json=stolen).status_code == 404
    assert httpx.get(f"{server}/projects").status_code == 401
    wrong = httpx.get(f"{server}/projects", headers={"Authorization": "Bearer nope"})
    assert wrong.status_code == 401


def test_database_enforces_isolation_without_the_api(server: str) -> None:
    """Even a query with no WHERE clause must see nothing outside its workspace."""
    import psycopg

    client(server).post("/projects", json={"name": "Hidden"})
    with psycopg.connect(os.environ["OFFCUT_DATABASE_URL"]) as conn:
        assert conn.execute("SELECT count(*) FROM projects").fetchone() == (0,)
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("SELECT * FROM api_tokens")


def plan_and_run(c: httpx.Client, project: str, source: str, request: str, **run: Any) -> Any:
    body = {"sourceId": source, "request": request}
    job = wait(c, c.post(f"/projects/{project}/plan", json=body).json()["id"])
    assert job["status"] == "succeeded", job
    plan = c.get(f"/projects/{project}/plans").json()[-1]
    done = c.post(f"/plans/{plan['id']}/run", json=run)
    assert done.status_code == 201, done.text
    return plan, done.json()


def test_library_own_files_marks_dictionary_and_credits(server: str, tmp_path: Path) -> None:
    c, stranger = client(server), client(server)
    built_in = c.get("/assets", params={"kind": "music"}).json()
    assert len(built_in) >= 10 and all(a["licence"] and a["builtIn"] for a in built_in)
    assert c.get("/assets", params={"q": "whoosh"}).json()[0]["category"] == "whoosh"

    sound = tmp_path / "bell.wav"
    make = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=880:d=0.6", str(sound)]
    subprocess.run(make, check=True)
    about = {"kind": "sound", "category": "sting", "name": "Bell"}
    data = sound.read_bytes()
    assert c.post("/assets", params=about, content=data).status_code == 422  # no licence
    about |= {"licence": "Recorded by me", "attribution": "Bell by me"}
    bad = c.post("/assets", params=about, content=b"not a sound")
    assert bad.status_code == 422 and "could not be read" in bad.json()["detail"]
    own = c.post("/assets", params=about, content=data)
    assert own.status_code == 201, own.text
    id_ = own.json()["id"]
    assert own.json()["asset"]["samples"] == 28800
    assert httpx.get(c.get(f"/assets/{id_}/media").json()["url"]).content[:4] == b"fLaC"
    assert stranger.get(f"/assets/{id_}/media").status_code == 404
    assert stranger.put(f"/assets/{id_}/mark", json={"mark": "banned"}).status_code == 404
    assert id_ not in {a["id"] for a in stranger.get("/assets").json()}
    assert c.put(f"/assets/{id_}/mark", json={"mark": "favourite"}).json()["mark"] == "favourite"
    assert c.delete(f"/assets/{built_in[0]['id']}").status_code == 409

    words = {"entries": {"Off Cut": "Offcut"}}
    assert c.put("/dictionary", json=words).json() == {"entries": {"off cut": "Offcut"}}
    assert stranger.get("/dictionary").json() == {"entries": {}}

    project, job = upload(c, make_video(tmp_path / "a.mp4", Fraction(30), 12).read_bytes())
    wait(c, job["id"])
    _, ran = plan_and_run(c, project, job["source"], "remove the pauses")
    op = {
        "id": "sfx-1", "type": "sfx", "startTick": 705_600_000 // 30, "endTick": 705_600_000 // 15,
        "track": "sounds", "params": {"assetId": id_}, "reason": "Added by hand",
        "confidence": 1, "createdBy": "user",
    }  # fmt: skip
    change = {"label": "Bell", "ops": [{"action": "put", "id": "sfx-1", "op": op}]}
    changed = c.patch(f"/edls/{ran['id']}/ops", json=change)
    assert changed.status_code == 201, changed.text
    # The description of the file comes from the library, not from the client.
    assert changed.json()["edl"]["assets"][0]["samples"] == 28800
    report = c.get(f"/edls/{changed.json()['id']}/licences").json()
    assert report["credits"] == "Bell by me" and report["items"][0]["licence"] == "Recorded by me"
    assert c.delete(f"/assets/{id_}").status_code == 409  # in use
    unknown = {**op, "id": "sfx-2", "params": {"assetId": "nope"}}
    change = {"label": "x", "ops": [{"action": "put", "id": "sfx-2", "op": unknown}]}
    assert c.patch(f"/edls/{changed.json()['id']}/ops", json=change).status_code == 422


def test_polished_edit_is_rendered_with_sound_and_checked(server: str, tmp_path: Path) -> None:
    c = client(server)
    project, job = upload(c, make_video(tmp_path / "a.mp4", Fraction(30), 20).read_bytes())
    source = job["source"]
    while c.get(f"/projects/{project}").json()["sources"][0]["status"] != "ready":
        time.sleep(0.1)
    plan, ran = plan_and_run(c, project, source, "make an epic video without captions")
    shown = plan["directions"][0]
    assert {"cut", "zooms", "sounds", "music", "effects"} <= set(shown["kinds"])
    assert shown["counts"]["music"] == 1 and len(shown["tracks"]) == 1
    kinds = {o["type"] for o in ran["edl"]["ops"]}
    assert "music" in kinds and "caption" not in kinds

    # Only the music goes; the rest is the same.
    _, quiet = plan_and_run(c, project, source, "remove the music")
    assert quiet["edl"]["ops"] == [o for o in ran["edl"]["ops"] if o["type"] != "music"]
    # Parts of a plan can be left out when it is run.
    _, some = plan_and_run(c, project, source, "add music and zooms", kinds=["music"])
    music = [o for o in some["edl"]["ops"] if o["type"] == "music"]
    assert len(music) == 1

    done = wait(c, c.post(f"/edls/{some['id']}/render").json()["id"])
    assert done["status"] == "succeeded", done
    render = c.get(f"/edls/{some['id']}").json()["renders"][0]
    assert render["report"]["ok"], render["report"]
    assert c.get(f"/edls/{some['id']}/captions.vtt").text.startswith("WEBVTT")

    lost = c.post(f"/sources/{source}/track", json={"frame": 0, "x": 0.5, "y": 0.5, "frames": 30})
    assert lost.status_code == 422 or lost.json()["path"][0] == [0, 0.5, 0.5]


def picture(path: Path) -> dict[str, Any]:
    shown = ["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(path)]
    streams = json.loads(subprocess.run(shown, check=True, capture_output=True).stdout)["streams"]
    return {s["codec_type"]: s for s in streams}


def test_one_edit_is_framed_and_rendered_in_several_shapes(server: str, tmp_path: Path) -> None:
    video = make_video(tmp_path / "in.mp4", Fraction(30), 6)
    c = client(server)
    project, job = upload(c, video.read_bytes())
    assert wait(c, job["id"])["status"] == "succeeded"
    asked = {"sourceId": job["source"], "aspect": "9:16"}
    done = wait(c, c.post(f"/projects/{project}/reframe", json=asked).json()["id"])
    assert done["status"] == "succeeded", done["error"]
    saved = c.get(f"/edls/{done['edlId']}").json()["edl"]
    assert saved["aspect"] == "9:16" and saved["ops"][0]["type"] == "reframe"
    split = wait(
        c, c.post(f"/projects/{project}/reframe", json=asked | {"layout": "split"}).json()["id"]
    )
    assert "second person" in split["notes"][0]
    assert (
        c.post(f"/projects/{project}/reframe", json=asked | {"aspect": "source"}).status_code == 422
    )

    # The shape is part of the edit, and changing it back is one step.
    edit = f"/edls/{split['edlId']}/ops"
    wide = c.patch(edit, json={"label": "Original shape", "aspect": "source"}).json()["edl"]
    assert wide["aspect"] == "source" and len(wide["ops"]) == len(saved["ops"])

    render = f"/edls/{done['edlId']}/render"
    made = wait(c, c.post(render, json={"aspects": ["9:16", "1:1", "source"]}).json()["id"])
    assert made["status"] == "succeeded", made["error"]
    renders = c.get(f"/edls/{done['edlId']}").json()["renders"]
    sizes = {}
    for r in renders:
        (tmp_path / "r.mp4").write_bytes(httpx.get(r["url"]).content)
        shown = picture(tmp_path / "r.mp4")["video"]
        sizes[r["aspect"]] = shown["width"], shown["height"]
    short = min(sizes["source"])
    assert sizes["1:1"] == (short, short) and sizes["9:16"][0] == short
    assert sizes["9:16"][1] > sizes["9:16"][0]


@pytest.mark.parametrize(
    ("codec", "name", "suffix"),
    [("hevc", "hevc", ".mp4"), ("av1", "av1", ".mp4"), ("prores", "prores", ".mov")],
)
def test_other_formats_pass_the_same_checks(
    server: str, tmp_path: Path, codec: str, name: str, suffix: str
) -> None:
    c = client(server)
    plain = make_video(tmp_path / "plain.mp4", Fraction(30000, 1001), 6)
    video = tmp_path / "in.mp4"
    tags = "h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1"
    copy = ["ffmpeg", "-v", "error", "-i", str(plain), "-map", "0", "-c", "copy", "-bsf:v", tags]
    subprocess.run([*copy, str(video)], check=True)
    project, job = upload(c, video.read_bytes())
    assert wait(c, job["id"])["status"] == "succeeded"
    first = {"sourceId": job["source"], "pacing": "natural"}
    edit = wait(c, c.post(f"/projects/{project}/edits", json=first).json()["id"])
    made = wait(c, c.post(f"/edls/{edit['edlId']}/render", json={"codec": codec}).json()["id"])
    assert made["status"] == "succeeded", made["error"]
    render = c.get(f"/edls/{edit['edlId']}").json()["renders"][0]
    assert render["report"]["ok"] and render["codec"] == codec
    (tmp_path / f"r{suffix}").write_bytes(httpx.get(render["url"]).content)
    streams = picture(tmp_path / f"r{suffix}")
    assert streams["video"]["codec_name"] == name
    for tag in ("color_space", "color_primaries", "color_transfer"):
        assert streams["video"][tag] == "bt709"
    assert streams["audio"]["codec_name"] == ("pcm_s24le" if codec == "prores" else "aac")


def said(source: str, words: list[Any]) -> None:
    """Replace what was heard, since the test video has tones and no speech."""
    import psycopg
    from psycopg.types.json import Jsonb

    with psycopg.connect(os.environ["OFFCUT_DATABASE_OWNER_URL"]) as conn:
        changed = conn.execute(
            "UPDATE analyses a SET result = %s FROM sources s WHERE s.id = %s "
            "AND a.source_sha256 = s.sha256 AND a.workspace_id = s.workspace_id "
            "AND a.analyser = 'transcript'",
            (Jsonb({"language": "en", "words": [w.model_dump() for w in words]}), source),
        )
        assert changed.rowcount == 1
        conn.execute(  # made from the old words, if they were made at all
            "DELETE FROM moments m USING sources s WHERE s.id = %s "
            "AND m.source_sha256 = s.sha256 AND m.workspace_id = s.workspace_id",
            (source,),
        )


def test_a_short_is_found_opened_and_leaves_the_long_video_alone(
    server: str, tmp_path: Path
) -> None:
    from .test_shorts import talk

    c = client(server)
    project, job = upload(c, make_video(tmp_path / "in.mp4", Fraction(30), 163).read_bytes())
    assert wait(c, job["id"])["status"] == "succeeded"
    source = job["source"]
    said(source, talk().words)
    assert c.get(f"/projects/{project}/shorts").json() == []
    find = {"sourceId": source, "longest": 60}
    assert c.post(f"/projects/{project}/shorts", json=find | {"longest": 7}).status_code == 422
    done = wait(c, c.post(f"/projects/{project}/shorts", json=find).json()["id"])
    assert done["status"] == "succeeded", done["error"]
    found = c.get(f"/projects/{project}/shorts").json()
    assert found and [x["score"] for x in found] == sorted(x["score"] for x in found)[::-1]
    assert c.get(f"/projects/{project}").json()["headEdlId"] is None  # looking changes nothing

    best = found[0]
    path = f"/shorts/{best['id']}/open"
    assert c.post(path, json={"variant": 9}).status_code in (404, 422)
    assert client(server).post(path, json={"variant": 0}).status_code == 404  # someone else
    made = wait(c, c.post(path, json={"variant": 0}).json()["id"])
    assert made["status"] == "succeeded", made["error"]
    view = c.get(f"/projects/{project}").json()
    short = next(v for v in view["edls"] if v["id"] == made["edlId"])
    assert view["headEdlId"] == made["edlId"] and short["branch"].startswith("Short: ")
    saved = c.get(f"/edls/{made['edlId']}").json()["edl"]
    assert saved["aspect"] == "9:16"
    kinds = {o["type"] for o in saved["ops"]}
    assert {"cut", "caption", "reframe"} <= kinds
    render = wait(c, c.post(f"/edls/{made['edlId']}/render", json={}).json()["id"])
    assert render["status"] == "succeeded", render["error"]
    report = c.get(f"/edls/{made['edlId']}").json()["renders"][0]["report"]
    assert report["ok"] and abs(report["expectedSeconds"] - best["variants"][0]["seconds"]) < 2


def test_a_project_for_other_editors_holds_everything_it_names(server: str, tmp_path: Path) -> None:
    import io
    import zipfile
    from urllib.parse import unquote
    from xml.etree import ElementTree

    c = client(server)
    project, job = upload(c, make_video(tmp_path / "in.mp4", Fraction(30), 12).read_bytes())
    assert wait(c, job["id"])["status"] == "succeeded"
    _, applied = plan_and_run(
        c, project, job["source"], "Remove pauses, add zooms, sounds and music"
    )
    edit = f"/edls/{applied['id']}"
    rows = c.get(f"{edit}/fidelity").json()
    assert rows and all(
        r[x] in ("editable", "approximated", "baked", "left out")
        for r in rows
        for x in ("premiere", "resolve", "otio")
    )
    assert client(server).get(f"{edit}/fidelity").status_code == 404
    for media in (True, False):
        done = wait(c, c.post(f"{edit}/export", json={"media": media}).json()["id"])
        assert done["status"] == "succeeded", done["error"]
        made = next(x for x in c.get(edit).json()["exports"] if x["media"] is media)
        assert made["report"]["ok"] and made["report"]["checks"]
        with zipfile.ZipFile(io.BytesIO(httpx.get(made["downloadUrl"]).content)) as z:
            assert z.testzip() is None
            names = z.namelist()
            assert {".xml", ".fcpxml", ".otio"} <= {Path(n).suffix for n in names}
            assert any(n.endswith("a.mp4") for n in names) is media
            xml = next(n for n in names if n.endswith(".xml"))
            tree = ElementTree.fromstring(z.read(xml))
            held = {Path(n).name for n in names}
            linked = {unquote(u.text or "").rsplit("/", 1)[-1] for u in tree.iter("pathurl")}
            assert linked and linked - held <= (set() if media else {"a.mp4"})
