# Offcut

Upload raw footage and say what it should become. Offcut shows a plan, makes the cuts, records each one with
its reason in an edit decision list (EDL), and renders the EDL with a deterministic compiler. The model never
touches pixels.

**Status: Phase 5 of 8.** Ask for an edit in your own words, look at the plan, run it, then change it by
asking again, on the timeline or in the transcript, with full version history. It makes the cuts and adds zooms, sound
effects, music, captions and visual effects. Export videos in any shape, Shorts, and projects for Premiere Pro,
DaVinci Resolve and OTIO.
[docs/lively-edits.md](docs/lively-edits.md) covers fast edits with big words and single-word captions.
[docs/phase-5.md](docs/phase-5.md) covers those outputs: how to use them, measurements and what is missing.
[docs/phase-4.md](docs/phase-4.md) covers zooms, sound, captions and effects.
[docs/phase-3.md](docs/phase-3.md) covers planning.
[docs/phase-2.md](docs/phase-2.md) covers the editor and [docs/phase-1.md](docs/phase-1.md) the pipeline.

## Run it

Needs Docker, about 10 GB of disk, and roughly 4 GB of free memory.

```sh
cp .env.example .env      # then replace every change-me value
docker compose up --build
```

Open http://localhost:3000 and choose a video. The first edit also downloads the speech model (about
480 MB), the first start a small language model for search (about 90 MB), and music is fetched when it is first
used. API docs are at http://localhost:8000/docs and running jobs at http://localhost:8233.

**Planning model.** Without one, simple rules plan the edits: they understand lengths, pace, and "remove" or
"keep" followed by a topic. For real understanding, set `ANTHROPIC_API_KEY` in `.env` to plan with Claude, or
point `OFFCUT_LOCAL_MODEL_URL` at a model on your own machine. `.env.example` explains both, and
[this note](docs/decisions/0008-models.md) says what each one sees.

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
| Asking, in a browser, in `web/` | `node tests/ask.browser.cjs http://localhost:3000 PROJECT_ID` |
| Zooms, sounds, captions, music, in a browser, in `web/` | `node tests/polish.browser.cjs http://localhost:3000 PROJECT_ID` |
| Shapes, Shorts and both exports, in a browser, in `web/` | `node tests/outputs.browser.cjs http://localhost:3000 PROJECT_ID` |
| Zooms, captions and beats of a finished video | `PYTHONPATH=. uv run python scripts/polish_check.py VIDEO EDL.json` |
| Quality of plans on your footage | `uv run python scripts/plan_check.py PROJECT_ID` |
| Words lost at cuts | `uv run python scripts/measure.py result.mp4 EDL_ID` |

The browser checks need the running stack and Playwright with Chromium (`npm i -g playwright`, then set
`NODE_PATH=$(npm root -g)`). The last four browser checks change the project you give them, so use a spare one.

## Layout

```
backend/
  offcut/
    timebase.py  edl.py  compiler.py   integer time, EDL schema, EDL -> render plan
    edits.py  versions.py              user changes, merging AI cuts, version tree
    analysis/                          transcript, loudness, silence, motion, people, camera
    brain/                             moments, planning model, cutter, polish agents, framing, Shorts
    media/                             probe, proxy, render, effects, sound mix, verification
    interchange/                       projects for Premiere, Resolve and OTIO, and their check
    library.py  api_library.py         sounds, music and pictures with their licences
    activities.py  workflows.py        idempotent steps and their durable order
    api.py  worker.py  migrate.py
  migrations/                          SQL, with row-level security per workspace
  library/                             sounds, fonts and a face finder that come with Offcut
  tests/  scripts/
web/                                   Next.js app
  src/edit/                            editing model: pure functions, tested against the compiler
  src/player/                          frame-accurate preview (WebCodecs, WebGL2, Web Audio)
fixtures/                              cases both languages must pass
docs/decisions/                        why things are the way they are
```
