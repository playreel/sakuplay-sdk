import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import sdk from '@sakuplay/game-sdk/package.json' with { type: 'json' };
import manifest from '../package.json' with { type: 'json' };
import { run } from '../src/run.js';
import { writeSession } from '../src/session-store.js';

let directory: string;
const apiUrl = 'https://api.example.test';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sakuplay-diagnostics-'));
});

afterEach(() => rm(directory, { recursive: true, force: true }));

async function cli(
  argv: string[],
  fetchApi: typeof fetch = () => Promise.reject(new Error()),
  env: Record<string, string> = {},
) {
  let stdout = '';
  let stderr = '';
  const exitCode = await run(argv, {
    configDir: directory,
    env,
    fetch: fetchApi,
    stdout: (value) => {
      stdout += value;
    },
    stderr: (value) => {
      stderr += value;
    },
    readStdin: () => Promise.reject(new Error('Unexpected read from stdin')),
    sleep: async () => {},
  });
  return { exitCode, stdout, stderr };
}

describe('sakuplay doctor', () => {
  it('reports the installed versions and the missing API configuration', async () => {
    expect(await cli(['--version'])).toEqual({
      exitCode: 0,
      stdout: `${manifest.version}\n`,
      stderr: '',
    });
    const result = await cli(['doctor', '--json']);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({
      status: 'api_url_missing',
      cliVersion: manifest.version,
      node: process.versions.node,
      credential: 'none',
      signedIn: false,
      apiReachable: false,
    });
  });

  it('reports an API key file as the credential in use without sending the key', async () => {
    const keyFile = join(directory, 'api-key');
    await writeFile(keyFile, 'prk_doctor_test\n');
    const requests: Request[] = [];
    const result = await cli(
      ['doctor', '--json', '--api-url', apiUrl],
      async (input, init) => {
        requests.push(new Request(input, init));
        return Response.json({ genres: [] });
      },
      { SAKUPLAY_API_KEY_FILE: keyFile },
    );
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      status: 'ok',
      credential: 'api_key_file',
      signedIn: false,
      apiReachable: true,
    });
    expect(requests[0]?.headers.get('authorization') ?? '').not.toContain('prk_doctor_test');
  });

  it('refuses to report ok when the API key file cannot be read', async () => {
    const result = await cli(
      ['doctor', '--json', '--api-url', apiUrl],
      async () => Response.json({ genres: [] }),
      { SAKUPLAY_API_KEY_FILE: join(directory, 'missing-key') },
    );
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      status: 'api_key_file_unreadable',
      credential: 'api_key_file',
      apiReachable: true,
    });
  });

  it('uses the stored API URL and probes it without the stored credentials', async () => {
    await writeSession(directory, { apiUrl, accessToken: 'access', refreshToken: 'refresh' });
    const requests: Request[] = [];
    const result = await cli(['doctor', '--json'], async (input, init) => {
      requests.push(new Request(input, init));
      return Response.json({ genres: [] });
    });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      status: 'ok',
      credential: 'session',
      signedIn: true,
      apiReachable: true,
    });
    expect(requests.map(({ url, method }) => ({ url, method }))).toEqual([
      { url: `${apiUrl}/genres`, method: 'GET' },
    ]);
    expect(requests[0]?.headers.get('authorization')).not.toContain('access');
    expect(await readFile(join(directory, 'session.json'), 'utf8')).toContain('refresh');
  });

  it('reports network failure and ignores a session for a different API', async () => {
    await writeSession(directory, { apiUrl, accessToken: 'access', refreshToken: 'refresh' });
    const result = await cli(['doctor', '--json', '--api-url', 'https://other.example.test']);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      status: 'api_unreachable',
      signedIn: false,
      apiReachable: false,
    });
  });
});

async function writeGame() {
  await writeFile(join(directory, 'index.html'), '<!doctype html>');
  await writeFile(join(directory, 'sakuplay.json'), '{}');
}

describe('sakuplay games sdk update', () => {
  it('creates the SDK file and replaces an older script with the same bundled bytes', async () => {
    await writeGame();
    const argv = ['games', 'sdk', 'update', directory];
    const sdkPath = join(directory, 'generated', 'sakuplay-sdk.js');
    const first = await cli(argv);
    expect(first.exitCode).toBe(0);
    expect(JSON.parse(first.stdout)).toEqual({ path: sdkPath, sdkVersion: sdk.version });
    const bytes = await readFile(sdkPath, 'utf8');
    expect(bytes).toBe(
      await readFile(new URL(import.meta.resolve('@sakuplay/game-sdk/global')), 'utf8'),
    );
    expect(bytes.startsWith(`/*! @sakuplay/game-sdk v${sdk.version} */`)).toBe(true);

    await writeFile(sdkPath, '/*! @sakuplay/game-sdk v0.0.0 */');
    expect((await cli(argv)).exitCode).toBe(0);
    expect(await readFile(sdkPath, 'utf8')).toBe(bytes);
  });

  it('refuses a directory outside a Game Package root', async () => {
    const result = await cli(['games', 'sdk', 'update', directory]);
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr)).toMatchObject({ code: 'sdk_update_invalid_package' });
  });

  it('refuses to write through a symlinked generated directory', async () => {
    await writeGame();
    const other = join(directory, 'outside');
    await mkdir(other);
    await symlink(other, join(directory, 'generated'), 'junction');
    const result = await cli(['games', 'sdk', 'update', directory]);
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr)).toMatchObject({ code: 'sdk_update_invalid_path' });
    await expect(readFile(join(other, 'sakuplay-sdk.js'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
