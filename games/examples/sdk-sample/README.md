# Dot Dash (SDK sample)

A portrait HTML5 Game that uses `@sakuplay/game-sdk`: tap the dot before it moves; a miss (or 15 seconds) ends the Round. The Game draws its own results screen and leaderboard; the Host shows nothing.

- `game/` is the Game Package. `sakuplay.json` declares `"sdk": 1` and the Game Data shape: a Save (`{ best, rounds }`, JSON Schema, at most 256 bytes) and one leaderboard `score` (higher is better, never below 0). `"showcase": true` puts it on the Game page at `/g/<gameId>` as a Leaderboard tab with day, week, month and all-time boards (Asia/Tokyo); the Game needs no extra call for that, `round.end` feeds every period.
- `game/generated/sakuplay-sdk.js` is the SDK's script build (`window.sakuplay`), copied by `pnpm --filter @sakuplay/game-sdk generate`; `pnpm check:generated` fails when it is stale. Games with a bundler can `import { sakuplay } from '@sakuplay/game-sdk'` instead.
- `intro.mp4` is its Intro Reel: 720x1280, 8 s, about 18 KB. Regenerate it with ffmpeg on your `PATH` (from the repository root): `node games/examples/sdk-sample/scripts/render-reel.mjs`.

What the Game calls (`game/game.js`):

| When            | Call                                         | Host does                                                                                                                      |
| --------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Load            | `sakuplay.data.load()`, then `ready()`       | Signed in: `GET /games/:id/save`. Anonymous: reads the Save kept on this device                                                |
| Results screen  | `sakuplay.data.save({ best, rounds })`       | Signed in: `PUT /games/:id/save` (checked against the Manifest). Anonymous: on the device                                      |
| Results screen  | `sakuplay.round.end({ score, top, around })` | Ends the Round (analytics, Qualified Play). Signed in: `POST /games/:id/rounds`. Anonymous: `unranked`, with the public top    |
| After `ready()` | `sakuplay.layout()` (automatic)              | Returns the menu capsule rect; the SDK sets `--sakuplay-safe-top` / `--sakuplay-safe-right`                                    |
| Sign-in button  | `sakuplay.player.signIn()`                   | Shows SakuPlay sign-in, merges the guest into the account, answers with the Player; `sign_in_unavailable` on a Host without it |

`round.end` always resolves unless the Manifest declares no such leaderboard: `status` is `ranked` (with `best`, `newBest`, `rank`, `previousRank`, `players`, `percentile`), `unranked` (not signed in) or `offline` (SakuPlay unreachable), and `top` / `around` are entries `{ rank, player, name, score, you }` to draw. Counters declared in the Manifest `data.stats` (`[{ "key": "coins", "kind": "counter" }]`) go up with `sakuplay.stats.increment('coins', 10)` (default 1; resolves with `{ key, value }`) and read back with `sakuplay.stats.get()` (every declared counter, 0 until it first goes up). They are kept per Player and Game in the `PlayerGameDO` and follow a guest into the account on sign-in; this sample does not use them. Call `increment` as often as the Game likes: the Host answers it at once and sends one sum per counter every 30 s, before `round.end`, and when the Game is hidden or closed. `data.save` works the same way after its first write: at most one write every 10 s, always the latest Save, and `data.load` returns it. Games that want the pieces separately call `sakuplay.player.current()`, `sakuplay.leaderboards.upload(key, score)` and `sakuplay.leaderboards.entries(key, { range: 'global' | 'around', start, count })`, the way Steamworks exposes the user and leaderboard calls.

A signed-out Player plays as a guest (`Guest XXXX`, ADR-0018) on Hosts that support it. `sakuplay.player.signIn()` is like `wx.login`: the Host shows SakuPlay sign-in, moves the guest's scores (the better one wins) and Save (the newer one wins) into the account, and resolves with the new `player.current()`. It rejects with `sign_in_cancelled` when the Player closes it, and `sign_in_unavailable` on a Host that cannot sign in from a Game (the web share page today). `sakuplay.player.onChange(listener)` hears every change of Player, including sign-in and sign-out from the Host's own menu, and returns a function that stops listening. A name the Player chose (`sakuplay profile set-name`) replaces `Player XXXX` in every Game.

Keep essential and interactive Game UI outside the Host's top-right menu capsule and its 8 px clearance. This Game puts its HUD and targets below `--sakuplay-safe-top`. You can also keep HUD elements to the left by using `--sakuplay-safe-right` as a right inset.

In a development entry point, import `warnAboutMenuOverlap` from `@sakuplay/game-sdk/preview` and call `await warnAboutMenuOverlap(sakuplay)` inside a Host once the HUD is visible. The helper requests layout, then checks visible DOM text and common controls against the reserved region. It reports overlapping elements once per page. Check canvas-drawn HUDs visually. Include the preview import only in your development entry point.

Leaderboard entries are `{ rank, player, name, score, you }`: `player` is the Player's id in this Game (the same as `player.current().id`, different in every other Game), `name` is what to show, and `you` marks the signed-in Player's own entry. The Save is **last writer wins**: `data.save` replaces the whole Save, so a Game that may run on two devices at once should only ever increase what it keeps (like `best`). The Save schema may use local ``but no `pattern`, `patternProperties` or``; `sakuplay games lint` refuses the rest.

Refusals reach the Game as a `SakuPlayError` with a stable `code` (`save_invalid`, `save_too_large`, `save_not_declared`, `leaderboard_not_declared`, `score_invalid`, `not_signed_in`, `taken_down`, `rate_limited`, `timeout`, `no_host`, …).

Check and publish from the repository root (Bash):

```bash
pnpm build
node packages/cli/dist/main.mjs games lint games/examples/sdk-sample/game
node packages/cli/dist/main.mjs games publish games/examples/sdk-sample/game \
  --video games/examples/sdk-sample/intro.mp4
```

The Seam 2 Playwright test (`packages/host-e2e`) publishes this directory and plays it in a fake web Host.
