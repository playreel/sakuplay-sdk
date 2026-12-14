import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { genres } from '@sakuplay/game-lint';
import { describe, expect, it } from 'vitest';
import manifest from '../package.json' with { type: 'json' };
import { mcpTools } from '../src/mcp.js';
import { usage } from '../src/run.js';

const docsDir = join(import.meta.dirname, '..', '..', '..', 'docs', 'agent');
const read = (name: string) => readFile(join(docsDir, name), 'utf8');
const tarball = `https://sakuplay.app/cli/sakuplay-cli-${manifest.version}.tgz`;

function cliReference(): string {
  return `# CLI reference

The \`sakuplay\` CLI, version ${manifest.version}. Install it with \`npm install --global ${tarball}\`, then set \`SAKUPLAY_API_URL=https://api.sakuplay.app\` and \`SAKUPLAY_API_KEY_FILE\` as the [quickstart](https://sakuplay.app/agent/quickstart.md) describes.

Output contract: a command prints its result as JSON on stdout and exits 0. A refusal prints \`{ "code": "...", "message": "..." }\` as JSON on stderr and exits non-zero. Act on \`code\`; the message is for people. API keys and guest tokens are refused in arguments (\`secret_in_argv\`); pass them with \`--api-key-stdin\` or \`SAKUPLAY_API_KEY_FILE\`.

Commands marked "Admins only" need a SakuPlay admin account.

\`\`\`text
${usage.trimEnd()}
\`\`\`
`;
}

describe('public agent docs', () => {
  it('carry the current CLI reference', async () => {
    if (process.env.SAKUPLAY_WRITE_AGENT_DOCS === '1') {
      await writeFile(join(docsDir, 'cli.md'), cliReference());
    }
    expect(
      await read('cli.md'),
      'docs/agent/cli.md is stale: run SAKUPLAY_WRITE_AGENT_DOCS=1 pnpm --filter @sakuplay/cli exec vitest run test/agent-docs.test.ts',
    ).toBe(cliReference());
  });

  it('pin the released CLI version everywhere they install it', async () => {
    const texts = await Promise.all(['quickstart.md', 'mcp.md', 'prompt.md'].map(read));
    const installs = texts.map((text) => [
      ...new Set(text.match(/https:\/\/sakuplay\.app\/cli\/[\w.-]+\.tgz/g)),
    ]);
    expect(installs).toEqual(texts.map(() => [tarball]));
  });

  it('list every Genre', async () => {
    expect(await read('game-package.md')).toContain(genres.join(', '));
  });

  it('list every MCP tool', async () => {
    const text = await read('mcp.md');
    const missing = mcpTools
      .map((tool) => tool.name)
      .filter((name) => !text.includes(`\`${name}\``));
    expect(missing).toEqual([]);
  });

  it('link only pages that exist', async () => {
    const pages = [
      'llms.txt',
      'quickstart.md',
      'game-package.md',
      'sdk.md',
      'porting.md',
      'mcp.md',
      'cli.md',
      'prompt.md',
    ];
    const texts = await Promise.all(pages.map(read));
    const linked = texts.flatMap((text) =>
      [...text.matchAll(/https:\/\/sakuplay\.app\/agent\/([\w-]+\.md)/g)].map(([, page]) => page),
    );
    expect(linked.filter((page) => !pages.includes(page ?? ''))).toEqual([]);
  });
});
