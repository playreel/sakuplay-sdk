import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { setTimeout } from 'node:timers/promises';

export type ToolRun =
  | { status: 'ok' }
  | { status: 'missing' }
  | { status: 'failed'; output: string };

export interface Io {
  env: Readonly<Record<string, string | undefined>>;
  configDir: string;
  fetch: typeof fetch;
  stdout(text: string): void;
  stderr(text: string): void;
  readStdin(): Promise<string>;
  sleep(ms: number): Promise<void>;
  runTool?(command: string, args: readonly string[]): Promise<ToolRun>;
}

const keptOutput = 2000;

export function runNodeTool(command: string, args: readonly string[]): Promise<ToolRun> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let output = '';
    child.stderr.on('data', (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-keptOutput);
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      resolve(
        error.code === 'ENOENT'
          ? { status: 'missing' }
          : { status: 'failed', output: error.message },
      );
    });
    child.on('close', (code) => {
      resolve(code === 0 ? { status: 'ok' } : { status: 'failed', output });
    });
  });
}

export function defaultConfigDir(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
  home: string,
): string {
  if (env.SAKUPLAY_CONFIG_DIR) return env.SAKUPLAY_CONFIG_DIR;
  if (platform === 'win32')
    return join(env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'sakuplay');
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'sakuplay');
  return join(env.XDG_CONFIG_HOME ?? join(home, '.config'), 'sakuplay');
}

export function nodeIo(): Io {
  return {
    env: process.env,
    configDir: defaultConfigDir(process.env, process.platform, homedir()),
    fetch: globalThis.fetch,
    stdout: (value) => process.stdout.write(value),
    stderr: (value) => process.stderr.write(value),
    readStdin: () => text(process.stdin),
    sleep: async (ms) => {
      await setTimeout(ms);
    },
    runTool: runNodeTool,
  };
}
