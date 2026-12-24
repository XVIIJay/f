# Offcut

Upload raw footage and get it back without the dead air. Offcut decides on cuts, records each one with its
reason in an edit decision list (EDL), and renders the EDL with a deterministic compiler. The model never
touches pixels.

**Status: Phase 2 of 8.** Upload footage, let Offcut cut the silence, then edit by timeline or transcript
with full version history, and export an MP4. See [docs/phase-2.md](docs/phase-2.md) for how to use the
editor, measurements, limits and what is next, and [docs/phase-1.md](docs/phase-1.md) for the pipeline.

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
| Editing model and types, in `web/` | `npm test && npm run typecheck` |
| Preview equals export, in a browser | `PYTHONPATH=. uv run python scripts/preview_check.py VIDEO_WITH_SPEECH` |
| Every edit in a browser, in `web/` | `node tests/editing.browser.cjs http://localhost:3000 PROJECT_ID` |
| Words lost at cuts | `uv run python scripts/measure.py result.mp4 EDL_ID` |

The browser checks need the running stack and Playwright with Chromium (`npm i -g playwright`, then set
`NODE_PATH=$(npm root -g)`). The editing check changes the project you give it, so use a spare one.

## Layout

```
backend/
  offcut/
    timebase.py  edl.py  compiler.py   integer time, EDL schema, EDL -> render plan
    edits.py  versions.py              user changes, merging AI cuts, version tree
    analysis/                          transcript, speech and loudness, silence cutter
    media/                             probe, proxy, render, verification (FFmpeg)
    activities.py  workflows.py        idempotent steps and their durable order
    api.py  worker.py  migrate.py
  migrations/                          SQL, with row-level security per workspace
  tests/  scripts/
web/                                   Next.js app
  src/edit/                            editing model: pure functions, tested against the compiler
  src/player/                          frame-accurate preview (WebCodecs, Web Audio)
fixtures/                              compiler cases both languages must pass
docs/decisions/                        why things are the way they are
```
