import { readFile } from 'node:fs/promises';
import type { Client } from '@sakuplay/api-client';
import { createClient, refusalOf } from '@sakuplay/api-client';
import type { Io } from './io.js';
import { CliRefusal, refusalCode } from './refusal.js';
import type { StoredSession } from './session-store.js';
import { readSession, writeSession } from './session-store.js';

export interface GlobalOptions {
  apiUrl: string | undefined;
  apiKeyStdin: boolean;
}

type Credential = { kind: 'api_key'; key: string } | { kind: 'session'; session: StoredSession };

const anonymousToken = 'anonymous';

export function resolveApiUrl(io: Io, options: GlobalOptions, session?: StoredSession): string {
  const apiUrl = options.apiUrl ?? io.env.SAKUPLAY_API_URL ?? session?.apiUrl;
  if (!apiUrl) {
    throw new CliRefusal(
      'api_url_missing',
      'Set SAKUPLAY_API_URL or pass --api-url, for example https://sakuplay-api.<account>.workers.dev.',
    );
  }
  return apiUrl;
}

export function clientFor(io: Io, apiUrl: string, token = anonymousToken): Client {
  return createClient({ baseUrl: apiUrl, token, fetch: io.fetch });
}

function nonEmptyKey(raw: string, source: string): string {
  const key = raw.trim();
  if (!key) throw new CliRefusal('api_key_empty', `The API key from ${source} is empty.`);
  return key;
}

export async function keyFromFile(path: string): Promise<string> {
  try {
    return nonEmptyKey(await readFile(path, 'utf8'), 'SAKUPLAY_API_KEY_FILE');
  } catch (error) {
    if (error instanceof CliRefusal) throw error;
    throw new CliRefusal(
      'api_key_file_unreadable',
      `Cannot read SAKUPLAY_API_KEY_FILE: ${(error as Error).message}`,
    );
  }
}

async function resolveCredential(io: Io, options: GlobalOptions): Promise<Credential> {
  if (options.apiKeyStdin) {
    return { kind: 'api_key', key: nonEmptyKey(await io.readStdin(), 'stdin') };
  }
  const keyFile = io.env.SAKUPLAY_API_KEY_FILE;
  if (keyFile) return { kind: 'api_key', key: await keyFromFile(keyFile) };
  const session = await readSession(io.configDir);
  if (session) return { kind: 'session', session };
  throw new CliRefusal(
    'not_signed_in',
    'Run `sakuplay login`, or pass an API key with --api-key-stdin or SAKUPLAY_API_KEY_FILE.',
  );
}

async function refreshed(io: Io, session: StoredSession): Promise<StoredSession> {
  try {
    const next = await clientFor(io, session.apiUrl).refreshSession({
      refreshToken: session.refreshToken,
    });
    const stored = { ...session, ...next };
    await writeSession(io.configDir, stored);
    return stored;
  } catch (error) {
    if (refusalOf(error)?.code === 'session_expired') {
      throw new CliRefusal('session_expired', 'The session expired. Run `sakuplay login` again.');
    }
    throw error;
  }
}

export interface Bearer {
  apiUrl: string;
  token: string;
}

export function asPlayer<T>(
  io: Io,
  options: GlobalOptions,
  call: (client: Client) => Promise<T>,
): Promise<T> {
  return withBearer(io, options, ({ apiUrl, token }) => call(clientFor(io, apiUrl, token)));
}

export async function withBearer<T>(
  io: Io,
  options: GlobalOptions,
  call: (bearer: Bearer) => Promise<T>,
): Promise<T> {
  const credential = await resolveCredential(io, options);
  if (credential.kind === 'api_key') {
    return call({ apiUrl: resolveApiUrl(io, options), token: credential.key });
  }
  const { session } = credential;
  const apiUrl = resolveApiUrl(io, options, session);
  if (!sameApi(apiUrl, session.apiUrl)) {
    throw new CliRefusal(
      'session_api_url_mismatch',
      `The stored session belongs to ${session.apiUrl}, not ${apiUrl}. Run \`sakuplay login\` against ${apiUrl}, or unset SAKUPLAY_API_URL / --api-url.`,
    );
  }
  try {
    return await call({ apiUrl: session.apiUrl, token: session.accessToken });
  } catch (error) {
    if (refusalCode(error) !== 'invalid_token') throw error;
    const next = await refreshed(io, session);
    return call({ apiUrl: session.apiUrl, token: next.accessToken });
  }
}

export function sameApi(a: string, b: string): boolean {
  try {
    return new URL(a).href.replace(/\/+$/, '') === new URL(b).href.replace(/\/+$/, '');
  } catch {
    return false;
  }
}
