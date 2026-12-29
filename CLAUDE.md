# Working on this project

- **Update log.** Every change players can notice gets an entry in `src/client/updates.js`, newest first, with a version bump there and in `package.json`. Write it as the developer speaking to players: what is new, changed or fixed, in fresh words. Never paste or paraphrase a request.
- **Pushing is releasing.** The public server follows the branch in `render.yaml` and restarts one minute after a push. Run `npm test` and `node server/index.js --check` first.
- **This repository is public.** `licensed/` is never committed, and engine, tests and docs use neutral words. `tests/release.test.js` checks this.
- Hosting: `docs/HOSTING.md`. Structure: `docs/ARCHITECTURE.md`.
- **Fit the game.** Anything new has to work with what is already there: breaking scenery and buildings, construction sites, wounds and lasting injuries, grabs and escapes, statuses and elements, flash strikes (decide whether it can land one), practice bouts, protection for new players, other players' screens, touch controls, and the drawing style in `src/client/layer.js`.
