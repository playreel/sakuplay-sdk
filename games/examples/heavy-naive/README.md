# Heavy Naive

A portrait card-draw Game that reports SDK loading progress as its image decodes finish. It calls `ready()` after drawing the first card and enabling the controls. It requests audio during startup and plays it on interaction. An unavailable image or audio clip leaves the card-draw controls usable. Its deterministic generator produces 181 files totaling about 9.5 MB. The fixture uses PNG textures, PCM WAV tones and JavaScript filler for the asset mix.

From the repository root, generate and lint the Game Package:

```bash
node games/examples/heavy-naive/generate.mjs
pnpm --filter @sakuplay/cli build
node packages/cli/dist/main.mjs games lint games/examples/heavy-naive/game
```

The generator writes the ignored `game/` directory. Generate it before local publishing. The [load-time runner](../../../packages/host-e2e/README.md#measure-share-page-load-time) publishes it to an isolated local development stack.

Pass `--without-progress` to the generator and publish the resulting Game Package as a separate Game to exercise the mobile resource-timing fallback. Play each Game twice to compare the first-open byte bar with the repeat-open startup bar.
