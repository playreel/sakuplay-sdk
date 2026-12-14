import { describe, expect, it } from 'vitest';
import { isPolicySource, scanSource } from '../source-policy.mjs';

const kinds = (path, source) => scanSource(path, source).map((item) => item.kind);

describe('source policy', () => {
  it('flags line and block comments', () => {
    expect(kinds('packages/a/src/x.ts', 'const a = 1; // note\n/* block */\n')).toEqual([
      'comment',
      'comment',
    ]);
  });

  it('flags useEffect imported from react, aliased or through the namespace', () => {
    expect(
      kinds('apps/web/src/a.tsx', "import { useEffect as run } from 'react';\nrun(() => {});\n"),
    ).toEqual(['useEffect']);
    expect(
      kinds('apps/web/src/b.tsx', "import * as React from 'react';\nReact.useEffect(() => {});\n"),
    ).toEqual(['useEffect']);
    expect(
      kinds(
        'apps/web/src/c.tsx',
        "import React from 'react';\nconst { useEffect } = React;\nuseEffect(() => {});\n",
      ),
    ).toEqual(['useEffect']);
  });

  it('flags the other effect hooks from react and useFocusEffect from expo-router', () => {
    expect(
      kinds(
        'apps/mobile/src/a.tsx',
        "import { useLayoutEffect, useInsertionEffect } from 'react';\nuseLayoutEffect(() => {});\nuseInsertionEffect(() => {});\n",
      ),
    ).toEqual(['useEffect', 'useEffect']);
    expect(
      kinds(
        'apps/web/src/b.tsx',
        "import * as React from 'react';\nReact.useLayoutEffect(() => {});\n",
      ),
    ).toEqual(['useEffect']);
    expect(
      kinds(
        'apps/mobile/src/c.tsx',
        "import { useFocusEffect as focus } from 'expo-router';\nfocus(() => {});\n",
      ),
    ).toEqual(['useEffect']);
    expect(
      kinds('apps/mobile/src/d.tsx', "import { useRouter } from 'expo-router';\nuseRouter();\n"),
    ).toEqual([]);
  });

  it('ignores a local function named useEffect', () => {
    expect(
      kinds(
        'apps/web/src/d.tsx',
        "import { useState } from 'react';\nconst useEffect = () => useState(0);\nuseEffect();\n",
      ),
    ).toEqual([]);
  });

  it('flags files over 1000 lines, including css and rust', () => {
    const long = 'a\n'.repeat(1001);
    expect(kinds('apps/web/src/big.css', long)).toEqual(['max-lines']);
    expect(kinds('apps/mobile-nsh/src/big.rs', long)).toEqual(['max-lines']);
    expect(kinds('apps/web/src/ok.css', 'a\n'.repeat(1000))).toEqual([]);
  });

  it('allows a script shebang and a vitest environment pragma', () => {
    expect(kinds('scripts/run.mjs', '#!/usr/bin/env node\nconsole.log(1);\n')).toEqual([]);
    expect(
      kinds('apps/web/test/a.test.tsx', `${'//'} @vitest-environment node\nexport {};\n`),
    ).toEqual([]);
  });

  it('flags runtime imports of devDependencies from a package src directory', () => {
    const manifest = {
      dependencies: { hono: '1' },
      devDependencies: { '@electric-sql/pglite': '1', vitest: '1', '@scope/types': '1' },
    };
    const scan = (path, source) =>
      scanSource(path, source, (root) => (root === 'apps/api' ? manifest : undefined)).map(
        (item) => item.kind,
      );
    expect(
      scan(
        'apps/api/src/a.ts',
        [
          "import { Hono } from 'hono';",
          "import { PGlite } from '@electric-sql/pglite';",
          "export { expect } from 'vitest';",
          "const lazy = () => import('@electric-sql/pglite/worker');",
          "import type { T } from '@scope/types';",
          "import { type U } from '@scope/types';",
          "import { readFile } from 'node:fs';",
          "import { x } from './x.js';",
        ].join('\n'),
      ),
    ).toEqual(['dev-dependency-import', 'dev-dependency-import', 'dev-dependency-import']);
    expect(
      scan('apps/api/test/a.test.ts', "import { PGlite } from '@electric-sql/pglite';"),
    ).toEqual([]);
    expect(scan('apps/api/drizzle.config.ts', "import { x } from 'vitest';")).toEqual([]);
  });

  it('allows bundled CLI imports while still flagging test-only devDependencies', () => {
    const manifest = {
      name: '@sakuplay/cli',
      devDependencies: { '@sakuplay/game-lint': 'workspace:*', '@sakuplay/api': 'workspace:*' },
    };
    const source = [
      "import { isUuid } from '@sakuplay/game-lint/paths';",
      "import { startTestApi } from '@sakuplay/api/testing';",
    ].join('\n');
    expect(scanSource('packages/cli/src/a.ts', source, () => manifest)).toMatchObject([
      { kind: 'dev-dependency-import', line: 2 },
    ]);
  });

  it('skips vendored skills, docs and generated code', () => {
    expect(isPolicySource('.agents/skills/x/a.ts')).toBe(false);
    expect(isPolicySource('docs/x.ts')).toBe(false);
    expect(isPolicySource('packages/api-client/src/generated/client.ts')).toBe(false);
    expect(isPolicySource('packages/api-client/src/index.ts')).toBe(true);
  });
});
