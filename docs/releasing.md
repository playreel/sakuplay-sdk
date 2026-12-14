# Release the SDK and CLI to npm

## One-time owner setup

1. Make `playreel/sakuplay-sdk` public. npm provenance requires a public source repository, and the release workflow refuses to run while the repository is private. [npm provenance requirements](https://docs.npmjs.com/generating-provenance-statements/)
2. Create the npm organization `sakuplay`. Use an npm maintainer account with two-factor authentication and rights to the unscoped `sakuplay` name.
3. Create the three package records on npm. Trusted publishers can only be configured for existing package records. To reserve an unpublished name, the owner can use npm staged publishing with npm 11.15 or later to stage a separate bootstrap version (for example `0.0.0`) and leave it unapproved. This creates npm's `0.0.0-stage` placeholder while the bootstrap contents stay in staging. Keep the real release versions below for the workflow. [npm staged publishing](https://docs.npmjs.com/staged-publishing/) · [npm trust prerequisites](https://docs.npmjs.com/cli/v11/commands/npm-trust/)
4. In **Settings → Trusted publishing** for each of `@sakuplay/game-sdk`, `@sakuplay/cli`, and `sakuplay`, select **GitHub Actions**. Enter organization `playreel`, repository `sakuplay-sdk`, and workflow `release.yml`. Leave the environment blank and allow direct publishing. Run the first successful release for each package within two days of configuring its publisher. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

## Release a version

Update the relevant package version on `main`. Keep the alias version and its pinned `@sakuplay/cli` dependency equal to the CLI version. For an SDK version change, run `pnpm --filter @sakuplay/game-sdk generate` and commit the updated sample script.

Tag the reviewed commit and push its tag. The initial tags are `sdk-v0.2.0` for the SDK and `cli-v0.1.0` for the CLI and alias. In GitHub Actions, **npm release → Run workflow** also accepts `sdk` or `cli`. It reads the version from the selected ref. The CLI release uploads `@sakuplay/cli` before `sakuplay`. If the CLI upload succeeds and the alias upload fails, dispatch `alias` for the same ref to retry just the alias.

GitHub Actions authenticates to npm with OIDC and publishes with provenance. A release consumes its npm version, so publish a new version if a correction is needed.

Before tagging a CLI release, make sure the platform repository's `main` points its `sdk` submodule at a commit that includes the release. The platform repository runs the CLI commands that need a real API against its own API test seam, so a CLI change is only covered end to end once the pointer moves.
