# Tap Tower (no-SDK sample)

A portrait HTML5 Game without `@sakuplay/game-sdk`: stack sliding blocks with one tap. It keeps the best score and play count in `localStorage`, which is per origin, so it relies on the `gameId` never changing (ADR-0007).

- `game/` is the Game Package: `sakuplay.json`, `index.html`, `style.css`, `game.js`. Scripts and styles are separate files because the sandbox CSP (`default-src 'self'`) blocks inline `<script>` and `<style>`.
- `intro.mp4` is its Intro Reel: 720x1280, 8 s, about 30 KB. Regenerate it with ffmpeg on your `PATH` (from the repository root):

  ```bash
  node games/examples/no-sdk-sample/scripts/render-reel.mjs
  ```

  The script prints the probed width, height, duration and size.

Keep essential and interactive Game UI outside the Host's top-right menu capsule and its 8 px clearance. Tap Tower leaves a 104 px right inset for the HUD when the SDK's `--sakuplay-safe-right` variable is unavailable.

Check and publish from the repository root (Bash):

```bash
pnpm build
node packages/cli/dist/main.mjs games lint games/examples/no-sdk-sample/game
node packages/cli/dist/main.mjs games publish games/examples/no-sdk-sample/game \
  --video games/examples/no-sdk-sample/intro.mp4
```

The CLI tests publish this directory through the in-process API (`packages/cli/test/games.test.ts`).
