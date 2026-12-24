"""Plan a set of requests on a real project and measure the edits they lead to.

Usage: python scripts/plan_check.py PROJECT_ID [REQUEST ...]
Uses the running stack and the planner it is set to. Changes nothing: plans are not run.
"""

import json
import os
import re
import sys
import time

import httpx

from offcut import db
from offcut.brain.cutter import frames_of, needs
from offcut.brain.director import covered
from offcut.brain.understand import load_footage
from offcut.edl import EditOp

REQUESTS = [
    "Make a 5 minute version",
    "Keep the best 60 seconds",
    "2 minutes, fast",
    "Make it faster",
    "Remove the parts where nothing happens",
    "Relaxed, about 10 minutes",
]
WORKSPACE = "SELECT workspace_id FROM projects WHERE id = %s"


def main() -> None:
    import psycopg

    api = httpx.Client(
        base_url=os.environ["OFFCUT_API_URL"],
        headers={"Authorization": f"Bearer {os.environ['OFFCUT_API_TOKEN']}"},
        timeout=60,
    )
    project = api.get(f"/projects/{sys.argv[1]}").json()
    source = project["sources"][0]["id"]
    with psycopg.connect(os.environ["OFFCUT_DATABASE_OWNER_URL"]) as owner:
        found = owner.execute(WORKSPACE, (project["id"],)).fetchone()
        assert found
        workspace = str(found[0])
    first_try, total, words_kept, clipped, orphans = 0, 0, 0, 0, 0
    for request in sys.argv[2:] or REQUESTS:
        started = time.monotonic()
        body = {"sourceId": source, "request": request}
        job = api.post(f"/projects/{project['id']}/plan", json=body).json()
        while job["status"] == "running":
            time.sleep(0.3)
            job = api.get(f"/jobs/{job['id']}").json()
        took = time.monotonic() - started
        if job["status"] != "succeeded":
            print(f"{request!r}: FAILED, {job['error']}")
            continue
        with db.workspace(workspace) as conn:
            plan = db.must(conn, "SELECT * FROM plans WHERE id = %s", job["planId"])
            row = db.must(conn, "SELECT * FROM sources WHERE id = %s", source)
            f = load_footage(conn, row)
        assert f
        total += 1
        first_try += plan["planner"] != "rules" and plan["usage"]["attempts"] == 1
        direction, result = plan["draft"]["directions"][0], plan["results"][0]
        ops = [EditOp.model_validate(o) for o in result["ops"]]
        spans = [[x / f.fps for x in frames_of(o, f.ticks_per_frame)] for o in ops]
        fillers = [s for s, o in zip(spans, ops, strict=True) if o.params["category"] == "filler"]
        for w in f.words:
            gone = sum(max(0.0, min(w.end, b) - max(w.start, a)) for a, b in spans)
            whole = gone > 0.9 * (w.end - w.start)
            on_purpose = any(a < w.end and b > w.start for a, b in fillers)
            words_kept += not whole
            if gone > 0.03 and not whole and not on_purpose:
                clipped += 1
                print(f"  {w.text!r} at {w.start:.2f} to {w.end:.2f} loses {gone:.2f} s")
        kept = {i for i in range(len(f.moments)) if not covered(f, i, ops)}
        orphans += sum(1 for i in kept if not needs(f.moments)[i] <= kept)
        print(
            json.dumps(
                {
                    "request": request, "planner": plan["planner"], "took": round(took, 1),
                    "attempts": plan["usage"]["attempts"], "usd": plan["usage"]["usd"],
                    "asked": direction["targetSeconds"], "got": result["seconds"],
                    "cuts": result["cuts"], "moments": f"{len(kept)}/{len(f.moments)}",
                    "note": re.sub(r"\s+", " ", plan["note"] or ""),
                }
            )
        )  # fmt: skip
    print(f"kept words partly cut: {clipped} of {words_kept} ({100 * clipped / words_kept:.2f}%)")
    print(f"kept moments without something they need: {orphans}")
    print(f"model plans valid on the first attempt: {first_try} of {total}")


if __name__ == "__main__":
    main()
