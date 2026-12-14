# Game SDK

The SDK is the only way a Game talks to SakuPlay. The Host (the web page or the app around the Game) answers each call and talks to the SakuPlay API for it. When SakuPlay can't be reached, calls resolve in an offline state or reject with a coded error.

## Add the SDK

For a Game without a bundler, write the SDK script into the package and load it before your Game code:

```sh
sakuplay games sdk update ./game
```

```html
<script src="generated/sakuplay-sdk.js"></script>
<script src="main.js"></script>
```

The script defines `window.sakuplay` and `window.SakuPlayError`. Set `"sdk": 1` in `sakuplay.json`. When lint reports `stale_sdk`, run `games sdk update` again. `sakuplay games port` adds the script for you.

## Start up

```js
sakuplay.loadingProgress(0);
const sprites = await loadSprites();
sakuplay.loadingProgress(0.7);
await buildFirstScene(sprites);
await sakuplay.ready();
```

- `sakuplay.ready()`: call once, when the Player can interact. The Host hides its loader.
- `sakuplay.loadingProgress(fraction)`: a number from 0 to 1 while startup work runs. Decreases and repeats are ignored, and calls after `ready()` are ignored. Returns at once.
- `sakuplay.version`: the SDK version.

## Rounds and leaderboards

```js
const result = await sakuplay.round.end({ score: 42, top: 5, around: 2 });
```

Call `round.end` when a run ends, then draw your own results screen; the Host shows nothing. `leaderboard` names a board declared in the Manifest and defaults to the first one. `round.end` resolves with:

- `status`: `ranked` (signed in), `unranked` (guest or signed out) or `offline`.
- When `ranked`: `best`, `newBest`, `rank`, `previousRank`, `players`, `percentile`.
- `top` and `around`: entries `{ rank, player, name, score, you }` to draw. Show `name`. `player` is an opaque id that differs in every Game, and `you` marks the current Player's entry.

Lower-level calls, if you need them: `sakuplay.leaderboards.upload(key, score)`, `sakuplay.leaderboards.entries(key, { range: 'global' | 'around', start, count })`, `sakuplay.score.submit(score, leaderboard)` and `sakuplay.leaderboard.top(key, n)`. Call `sakuplay.gameOver()` when a run ends if the Game doesn't report a score.

## Saves

```js
const save = (await sakuplay.data.load()) ?? { best: 0, rounds: 0 };
await sakuplay.data.save({ best: Math.max(save.best, score), rounds: save.rounds + 1 });
```

- Declare the Save in `sakuplay.json` under `data.save` (a JSON Schema and `maxBytes`).
- `data.save` replaces the whole Save, and the last write wins. A Game that may run on two devices at once should only ever increase what it keeps, like `best`.
- Signed out, the Host keeps the Save on the device and moves it into the account when the Player signs in.
- Save as often as you like. The Host sends at most one write every 10 seconds, always the latest.
- Save only what the Player would miss: best score, unlocked levels, settings.

A ported Game that already uses `localStorage` can keep that code: load the Save first, install a `localStorage` stand-in backed by it, then start the Game scripts.

## Stats

```js
await sakuplay.stats.increment('coins', 10);
const stats = await sakuplay.stats.get();
```

Declare counters in `data.stats`. `increment` resolves at once with `{ key, value }` (the default step is 1); the Host sends one sum per counter every 30 seconds, before `round.end`, and when the Game is hidden or closed. `get` returns every declared counter, 0 until it first goes up.

## Players and sign-in

- `sakuplay.player.current()`: the Player as this Game sees them, `{ id, name, ... }`. A signed-out Player plays as a guest (`Guest XXXX`) on Hosts that support it.
- `sakuplay.player.signIn()`: shows SakuPlay sign-in, merges the guest into the account (the better score and the newer Save win), and resolves with the new Player. Rejects with `sign_in_cancelled` when the Player closes it, or `sign_in_unavailable` on a Host that can't sign in from a Game.
- `sakuplay.player.onChange(listener)`: hears every change of Player, including sign-in and sign-out from the Host menu. Returns a function that stops listening.

## The menu capsule

The Host draws an 88 x 32 menu capsule 8 px from the top-right corner, below the safe area. Keep interactive and essential UI out of it and an 8 px clearance around it. After `ready()`, the SDK sets these CSS variables on `<html>`:

- `--sakuplay-safe-top`: the first y below the capsule. Start content or a canvas container there.
- `--sakuplay-safe-right`: the right inset that keeps a top row left of the capsule.

```css
.hud {
  padding-right: var(--sakuplay-safe-right, 104px);
  display: flex;
  flex-wrap: wrap;
}
.stage {
  position: absolute;
  inset: var(--sakuplay-safe-top, calc(env(safe-area-inset-top) + 48px)) 0 0 0;
}
```

For a canvas Game, size the canvas from its container (`clientWidth` and `clientHeight`) and re-measure with a `ResizeObserver`, because the variables change after `ready()` without a `resize` event. `sakuplay.layout()` returns the capsule rectangle if you need it in code.

## Errors

Calls reject with a `SakuPlayError` whose `code` is stable: `not_signed_in`, `sign_in_unavailable`, `sign_in_cancelled`, `not_found`, `taken_down`, `leaderboard_not_declared`, `score_invalid`, `save_not_declared`, `save_too_large`, `save_invalid`, `stat_not_declared`, `stat_invalid`, `invalid_request`, `account_banned`, `rate_limited`, `network_error`, `host_error`, `timeout`, `no_host`. Outside a Host (a plain browser tab), calls reject with `no_host`; keep the Game playable anyway.
