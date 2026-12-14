# SakuPlay SDK and CLI

Creator tools for [SakuPlay](https://sakuplay.app), the vertical feed of short games. Build an HTML5 portrait Game with the SDK, check and publish it with the CLI.

| Package                                    | npm                  | What it is                                                      |
| ------------------------------------------ | -------------------- | --------------------------------------------------------------- |
| [`packages/game-sdk`](packages/game-sdk)   | `@sakuplay/game-sdk` | The optional SDK a Game uses to talk to its Host                |
| [`packages/cli`](packages/cli)             | `@sakuplay/cli`      | The `sakuplay` CLI and MCP server for Creators and their agents |
| [`packages/npm-alias`](packages/npm-alias) | `sakuplay`           | Lets `npx sakuplay` run `@sakuplay/cli`                         |

The CLI bundles these workspace packages, which are not published on their own:

- `packages/game-protocol`: the versioned Host ⇄ Game messages and the sandbox security headers.
- `packages/game-data`: Game Data schemas and validation.
- `packages/game-lint`: Static Review of a Game Package.
- `packages/game-bridge`: the Host side of the SDK bridge, used by `sakuplay games preview`.
- `packages/api-client`: the SakuPlay API client, generated from [`packages/api-client/openapi.json`](packages/api-client/openapi.json).

[`games/examples`](games/examples) holds sample Game Packages, with and without the SDK.

## Docs for agents

[`docs/agent`](docs/agent) is the Creator and agent documentation that sakuplay.app serves at [`/llms.txt`](https://sakuplay.app/llms.txt) and `/agent/*.md`. `packages/cli/test/agent-docs.test.ts` keeps `docs/agent/cli.md` in step with the CLI's usage text, genres and MCP tools.

## Develop

Requires Node.js 22 or later and pnpm.

```bash
pnpm install
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test
pnpm build
```

`packages/api-client/openapi.json` is exported by the SakuPlay platform, which is developed in a separate private repository that includes this one as a git submodule. Do not edit it by hand.

## Release

See [docs/releasing.md](docs/releasing.md).

## License

[MIT](LICENSE)
