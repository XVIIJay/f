# Hosting the public build

One Node process serves the page, runs the world and carries the chat. Players open the address, choose **Play online**, match three seals once, and are in.

## Quickest: Render

1. Open `https://render.com/deploy?repo=https://github.com/XVIIJay/f/tree/claude/dazzling-goodall-wu2orz` and sign in. `render.yaml` fills in everything.
2. Approve the service. It asks for a paid instance and a 1 GB disk because the free tier has no disk: characters would be erased whenever it slept or restarted.
3. Share the `onrender.com` address it gives you.
4. Copy `ADMIN_KEY` from the service's Environment page and keep it private.

## Ping

Ping is two things: how far away the server is, and how long it is busy with something else. The second is ours, and is under a millisecond most of the time. The first is not: the signal needs about a millisecond for every 100 km there and back, and real lines are longer than the map. Single digits need a server in the players' own region, and one millisecond needs it in the same town.

- **Region.** Render starts a service in Oregon unless told otherwise, and cannot move it later. To be closer to your players, create a second service in Ohio, Virginia, Frankfurt or Singapore, and bring the contents of the disk (`DATA_DIR`) along while both are stopped, or nobody's character will be there.
- **Size.** The smallest paid plan is half a processor, and a host enforces that by stopping the whole program for up to a tenth of a second whenever the half is used up. Measured with that limit, twelve players fighting in one place, worst one percent of pings: 98 ms before 0.54.2, about 6 ms since. With 24 players it is about 40 ms again, and a full processor is worth its price.

`server/index.js` starts the game with the settings in `EVEN`. To measure a change, limit the process to half a processor and connect real sockets; without the limit everything looks fine.

## An address of your own

Browsers keep characters per address, so switching addresses without preparation would make everybody look new. Do it in this order:

1. Buy the name yourself, from any registrar. Do not write it into this public repository before it is yours.
2. In Render: the service, **Settings**, **Custom Domains**, **Add Custom Domain**, and enter the `www` form. Render adds the bare one and forwards it.
3. At the registrar's DNS page, delete parking records and any `AAAA` records. Add two `CNAME` records, `www` and `@`, both pointing at the service's `onrender.com` address, unproxied. If `@` cannot be a `CNAME` there, use `ALIAS`, or an `A` record with the address Render shows.
4. Back in Render, press **Verify**. The certificate follows by itself.
5. When the new address opens the game, set `HOME` in `server/home.js` and push, or set `SITE_URL` on the host.

From then on the server asks the new address for its status once a minute. While that reaches this same process, the old address packs up what each visitor's browser holds (online key, solo saves, settings) and forwards them with a code that works once, for two minutes. If the new address breaks, forwarding stops by itself. Leave the `onrender.com` address switched on, or people who only know that one cannot be brought along.

## Anywhere else

```
docker build -t game . && docker run -d --restart unless-stopped -p 80:8080 -v game-saves:/data \
  -e UPDATE_REPO=XVIIJay/f -e UPDATE_BRANCH=claude/dazzling-goodall-wu2orz -e ADMIN_KEY=<long random text> game
```

Without Docker: `npm ci --omit=dev`, then `npm run public` with the same variables. Put HTTPS in front of it and set `TRUST_PROXY=1` when you do.

## Updates

`server/run.js` checks the branch every 30 seconds. After a push it:

1. downloads the release and starts it privately; if it cannot run, it is skipped and the live server is untouched
2. ignores it if only documentation or tests changed
3. shows everyone a one-minute countdown, with chat reminders at thirty and ten seconds
4. saves, swaps, and lets every open page reconnect, reload and put its player back where they stood
5. goes back to the previous release if the new one keeps crashing at start

Pushing again during a countdown keeps the same deadline and ships the newer release.

| Variable | Meaning | Default |
| --- | --- | --- |
| `UPDATE_REPO`, `UPDATE_BRANCH` | What to follow. Unset means no automatic updates | none, `main` |
| `UPDATE_DELAY` | Seconds of warning | 60 |
| `DATA_DIR` | Where characters and the world are saved. Must survive restarts | `data` |
| `ADMIN_KEY` | At least 12 characters. Enables the admin commands | off |
| `ADMIN_COMMAND` | What to type into the chat to open the control room, see below. Set it on the host only, never in a file here | off |
| `SITE_URL` | The address players are forwarded to, see above | off |
| `MAX_PLAYERS` | Players online at once | 100 |
| `TRUST_PROXY` | `1` behind a proxy or host, so limits apply to real addresses | off |
| `VERIFY` | `off` removes the person check | on |

## Saves

Everything lives in `DATA_DIR`: one file per content pack, `backups/` with the last 24 hourly and 30 daily copies, and `pass.key`, which signs the note that lets a checked device skip the person check. A damaged save is set aside and the newest good copy is used. To go back by hand, stop the service and copy a file from `backups/` over the main one.

`/status` reports `"saves":"own disk"` when the data directory is on its own volume. If it says `"shared disk"` on a host that wipes files between restarts, attach a disk before inviting anyone.

## The installed game

Players can install the game from the title screen. It is the same page in a window of its own, so it plays on this server and follows every release without anything to upload. Browsers only allow it over https (or on localhost). An installed game belongs to the address it came from: after a move to a new address it still opens and takes its characters along, but it is best installed again from there.

## The control room

Set `ADMIN_COMMAND` in the host's own settings to a slash and at least six characters, spaces allowed, not beginning with a word the chat already knows. Whoever types that into the chat gets a panel for changing anybody on the server: path, trait, technique, level, body, items, jobs, where they are, and the world around them. `/admin <ADMIN_KEY>` opens it as well.

Nothing that starts with a slash is ever shown in chat, and the command by itself is swallowed even without one. It is compared on the server; the page, the log and the save file never contain it. A wrong one gets the ordinary list of commands, and eight wrong ones in ten minutes shut the door on that address for a while. From the panel its owner can make further commands for other people and take each back on its own. What is done there is written to `admin.log` in the data directory. To change the owner's command, change the setting.

## Running the community

In chat: `/admin <key>` once per visit, then `/announce text`, `/kick name`, `/ban name`, `/unban name`, `/restart`. Reports, with the person's recent messages, are written to `reports.log` in the data directory. Players can mute anyone by clicking their name.

## Which world is served

The public repository contains only the original pack, so that is what a public server runs. A franchise pack stays private and the server refuses to expose one without `LICENSE_CONFIRMED=yes`; see [CONTENT_LICENSING.md](CONTENT_LICENSING.md). Holders of written permission can keep `licensed/<id>` in a private repository and set `PACK_REPO`, `PACK_TOKEN`, `LICENSE_CONFIRMED=yes` and `PACK=licensed/<id>/index.js`. The token only needs read access to that repository's contents. Pushes there are picked up like any other release. Keep a copy of the permission itself in the private repository.

## Whose character is whose

A device is recognised by a random key it alone holds, never by its address. The key lives in the browser's local storage and its database; no cookie is used. Each character is stamped with the fingerprint of the key that made it, and the server checks that stamp whenever a character is listed, played or deleted.

Devices also hold a signed copy of their own characters, refreshed every 30 seconds of play. If the server's record of that player is missing, the copy is accepted once its signature, key and character are verified. Characters that have died for good are never restored. Nothing that happens while a player is disconnected can kill a character: the body can be beaten, but it is saved as knocked out. A final death is kept on the account until its player has seen the screen that explains it. Set `ADMIN_KEY` so signatures survive a host that wipes its disk; without it, the signing key is `pass.key` in `DATA_DIR` and is lost along with the saves.
