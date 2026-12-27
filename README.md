# Cursebound Online

A 2D pixel-art supernatural MMORPG with a swappable content layer. One authoritative simulation runs both a shared-world server and an offline solo mode in the browser. There are no sprite sheets, sound files or map files: every character, building, tile, effect and note is generated from code in this repository.

The bundled setting is **Lantern Tide**, original to this project.

## Run it

Needs Node 20 or newer.

```sh
npm install
npm start          # shared world at http://localhost:8080
npm test           # engine, content, story, economy and server tests
npm run build      # static solo build in dist/original (host it anywhere)

node tools/playtest.js life    # bot plays each level bracket; also: boss, story
```

`PORT`, `HOST` and `DATA_DIR` configure the server. Characters are saved every 30 seconds and on shutdown. Put a TLS proxy in front of it before opening it to the internet.

## Controls

| Action | Keyboard and mouse |
| --- | --- |
| Move, sprint | WASD, Shift |
| Light, heavy | Left and right mouse, or J and K |
| Dodge, guard | Space, F |
| Flash step, then attack for a speed blitz * | Q |
| Grab * | C |
| While holding: beat, smash, drag by the face, suplex | Light, heavy, toward + heavy, away + heavy |
| While holding: knee, run into a wall, throw, technique | Space, Q, C, 1 to 6 |
| Chase someone you launched: relay, spike, catch * | Light, heavy, C |
| Land on your feet after being launched | Space |
| Counter * | Z |
| Barrage * | Hold X |
| Charge a heavy * | Hold the heavy button |
| Swap with your passenger | H |
| Techniques, domain | 1 to 6, G |
| Reinforce, heal, circle, shroud | R, T, V, B |
| Interact, finish a weakened enemy, revive | E |
| Vessel, once you share a body | Tab |
| Chat | Enter, then Tab to change channel |
| Quick items | 7, 8, 9 |

Touch controls appear on phones and tablets. Gamepads work. `F1` in game explains the combat system.

Moves marked * are learned in the skill tree.

## Put it online

[Host it for other people](docs/HOSTING.md): one service serves the page, the game and the chat, follows this repository, and updates itself with a five-minute warning.

## Death

Death is permanent from level 5. Some characters find that death is not quite the end. See [Mortality and vessels](docs/MORTALITY.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md): how the pieces fit, and how to add content
- [Content licensing](docs/CONTENT_LICENSING.md): what is original, what is licensed, and how the two are kept apart
- [Status](docs/STATUS.md): what is finished, what is thin, and what is not built
