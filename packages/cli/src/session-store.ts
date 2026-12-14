import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CliRefusal } from './refusal.js';

export interface StoredSession {
  apiUrl: string;
  accessToken: string;
  refreshToken: string;
}

function sessionPath(configDir: string): string {
  return join(configDir, 'session.json');
}

function isStoredSession(value: unknown): value is StoredSession {
  if (typeof value !== 'object' || value === null) return false;
  const { apiUrl, accessToken, refreshToken } = value as Record<string, unknown>;
  return (
    typeof apiUrl === 'string' &&
    typeof accessToken === 'string' &&
    typeof refreshToken === 'string'
  );
}

function corrupt(path: string): CliRefusal {
  return new CliRefusal(
    'session_corrupt',
    `The stored session at ${path} is unreadable. Run \`sakuplay logout\`, then \`sakuplay login\`.`,
  );
}

export async function readSession(configDir: string): Promise<StoredSession | undefined> {
  const path = sessionPath(configDir);
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw corrupt(path);
  }
  if (!isStoredSession(parsed)) throw corrupt(path);
  return parsed;
}

export async function writeSession(configDir: string, session: StoredSession): Promise<void> {
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  const path = sessionPath(configDir);
  const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 });
    await chmod(temporary, 0o600);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  await chmod(path, 0o600);
}

export async function deleteSession(configDir: string): Promise<boolean> {
  const path = sessionPath(configDir);
  try {
    await rm(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}
