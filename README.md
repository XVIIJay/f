# Offcut

Upload raw footage and get it back without the dead air. Offcut decides on cuts, records each one with its
reason in an edit decision list (EDL), and renders the EDL with a deterministic compiler. The model never
touches pixels.

**Status: Phase 1 of 8.** Upload, proxy, transcript, EDL, compiler, silence cuts and MP4 render work end to
end. See [docs/phase-1.md](docs/phase-1.md) for measurements, limits and what is next.

## Run it

Needs Docker, about 10 GB of disk, and roughly 4 GB of free memory.

```sh
cp .env.example .env      # then replace every change-me value
docker compose up --build
```

Open http://localhost:3000 and choose a video. The first edit also downloads the speech model (about
480 MB). API docs are at http://localhost:8000/docs and running jobs at http://localhost:8233.

Local development only: the web app has no sign-in ([why](docs/decisions/0001-stack.md)). Ports are bound
to this machine.

## Work on it

```sh
docker compose up -d --wait postgres storage temporal
cd backend && uv sync
source scripts/dev-env.sh
python -m offcut.migrate --seed
uvicorn offcut.api:app --reload          # terminal 1
python -m offcut.worker                  # terminal 2
cd web && npm install && npm run dev     # terminal 3, after sourcing dev-env.sh
```

Prefix Python commands with `uv run`, or activate `backend/.venv`. The host needs FFmpeg 6.1 or newer 6.x.

| Check | Command, in `backend/` |
|---|---|
| Unit and golden-frame tests | `uv run pytest -m "not stack" -n 4` |
| Tests against the real services | `source scripts/dev-env.sh && uv run pytest -m stack` |
| Lint and types | `uv run ruff check . && uv run mypy` |
| Full run on your own video | `uv run python scripts/e2e.py VIDEO --out result.mp4` |
| Words lost at cuts | `uv run python scripts/measure.py result.mp4 EDL_ID` |

## Layout

```
backend/
  offcut/
    timebase.py  edl.py  compiler.py   integer time, EDL schema, EDL -> render plan
    analysis/                          transcript, speech and loudness, silence cutter
    media/                             probe, proxy, render, verification (FFmpeg)
    activities.py  workflows.py        idempotent steps and their durable order
    api.py  worker.py  migrate.py
  migrations/                          SQL, with row-level security per workspace
  tests/  scripts/
web/                                   Next.js app
docs/decisions/                        why things are the way they are
```
