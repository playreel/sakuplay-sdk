# SakuPlay CLI

Requires Node.js 22 or later. Once the packages are released, try the CLI with npm.

```sh
npx sakuplay --version
npx sakuplay --help
```

To install the CLI globally, run `npm install --global @sakuplay/cli`. To pin it for an agent, run `npx @sakuplay/cli@0.1.0 --version`.

## Check a Game Package

Pass the directory with `index.html` and `sakuplay.json` to Static Review. The example assumes the Game Package is in `./game`.

```sh
npx sakuplay games lint ./game
```

If lint reports `stale_sdk` for the standalone script, run `npx sakuplay games sdk update ./game`. This replaces `generated/sakuplay-sdk.js` with the CLI's bundled SDK build and returns its absolute path and `sdkVersion` as JSON. Run lint again afterward. If the Game bundles the ESM SDK, update its `@sakuplay/game-sdk` dependency and rebuild it.

## Port an existing HTML Game

```sh
sakuplay games port ./original.zip ./game --json
sakuplay games port ./original ./game --fetch
```

Pass a directory, ZIP or standalone HTML file and a new output directory. You can also use
`--out <dir>`. The command keeps the source intact, moves inline script and style blocks into
files, installs the bundled SDK and adds a portrait Manifest when one is missing. If it cannot
find an existing SDK `ready()` call, it adds one on window load. Move that call to the point where
the Player can interact if your startup continues after load.

`--fetch` downloads the HTTPS scripts and stylesheets linked from the HTML. The generated
`vendor/sources.json` records the URL, SHA-256 and any detected license header for each file.
Review fonts, module imports and other assets referenced by downloaded code. The port report
also flags inline handlers and style attributes, CSP-sensitive JavaScript, and localStorage use.
Follow the [porting checklist](https://github.com/playreel/sakuplay/blob/main/docs/creators/porting-html-games.md) to finish the Game.

The command runs `games lint` on the output and exits with its status. A lint failure leaves the
output in place so you can fix it. With `--json`, stdout contains the changes, downloads, review
items and lint result. The `games_port` MCP tool takes `src`, `out` and an optional boolean `fetch`.

## Check the CLI setup

```sh
npx sakuplay doctor --json --api-url https://api.sakuplay.app
```

`doctor` prints `status`, `cliVersion`, `node`, `signedIn`, and `apiReachable` as JSON. It uses `--api-url`, then `SAKUPLAY_API_URL`, then the stored session's API URL. The probe calls the public Genres endpoint with a five-second timeout. `signedIn` indicates that a local login session exists for that API and can be read. Use `whoami` to validate the session with the API.

The report exits zero when it can print its findings. Agents should read `status`: `ok`, `api_url_missing`, `api_unreachable`, or `session_unreadable`. Local lint and SDK update work offline.
