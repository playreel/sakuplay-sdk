import manifest from '../package.json' with { type: 'json' };
import { clientFor, keyFromFile, sameApi, type GlobalOptions } from './api.js';
import type { Io } from './io.js';
import { readSession, type StoredSession } from './session-store.js';

export const cliVersion = manifest.version;

async function apiReachable(io: Io, apiUrl: string): Promise<boolean> {
  try {
    const result = await clientFor(io, apiUrl).listGenres(undefined, {
      signal: AbortSignal.timeout(5_000),
    });
    return Array.isArray(result.genres);
  } catch {
    return false;
  }
}

async function keyFileReadable(path: string): Promise<boolean> {
  try {
    await keyFromFile(path);
    return true;
  } catch {
    return false;
  }
}

export async function doctor(io: Io, options: GlobalOptions) {
  let session: StoredSession | undefined;
  let sessionUnreadable = false;
  try {
    session = await readSession(io.configDir);
  } catch {
    sessionUnreadable = true;
  }

  const apiUrl = options.apiUrl ?? io.env.SAKUPLAY_API_URL ?? session?.apiUrl;
  const keyFile = io.env.SAKUPLAY_API_KEY_FILE;
  const keyReadable = !!keyFile && (await keyFileReadable(keyFile));
  const signedIn = !!session && !!apiUrl && sameApi(apiUrl, session.apiUrl);
  const reachable = !!apiUrl && (await apiReachable(io, apiUrl));
  const status = sessionUnreadable
    ? 'session_unreadable'
    : !apiUrl
      ? 'api_url_missing'
      : keyFile && !keyReadable
        ? 'api_key_file_unreadable'
        : reachable
          ? 'ok'
          : 'api_unreachable';
  return {
    status,
    cliVersion,
    node: process.versions.node,
    credential: keyFile ? 'api_key_file' : signedIn ? 'session' : 'none',
    signedIn,
    apiReachable: reachable,
  };
}
