# SakuPlay Game SDK

Once the package is released, install it in your Game project with `npm install @sakuplay/game-sdk`. Import the ESM entry in your bundler and ship its output in the Game Package. The package includes TypeScript declarations.

For a Game without a bundler, run `npx sakuplay games sdk update ./game`, where `./game` contains `index.html` and `sakuplay.json`. Load the script ahead of your Game code with `<script src="generated/sakuplay-sdk.js"></script>`. The script provides `window.sakuplay` and `window.SakuPlayError`. If you need the script from the SDK npm package, its export is `@sakuplay/game-sdk/global`.

Call `sakuplay.loadingProgress(fraction)` as startup work completes, such as decoding images or building the first scene. The fraction is a number from 0 to 1. The SDK clamps finite values, ignores decreases and repeated values, and sends at most one notice per 100 ms. The method returns immediately without a Host response. The SDK ignores further reports once the Game calls `ready()`.

```js
import { sakuplay } from '@sakuplay/game-sdk';

sakuplay.loadingProgress(0);
const sprites = await loadSprites();
sakuplay.loadingProgress(0.7);
await showFirstScene(sprites);
await sakuplay.ready();
```

Call `ready()` when the Player can interact. The mobile Host uses loading progress on repeat opens after 400 ms. The web Host records whether the Game reported progress when it marks readiness. See [protocol messages](../game-protocol/README.md) and the [Dot Dash sample](../../games/examples/sdk-sample/README.md).

`sakuplay.version` is the SDK version, and the script build `sakuplay-sdk.js` starts with `/*! @sakuplay/game-sdk v<version> */`. `sakuplay games lint` warns `stale_sdk` when a Game ships an older or unstamped build. Older builds keep working, because the SDK only adds calls and the Hosts accept every older message type.
