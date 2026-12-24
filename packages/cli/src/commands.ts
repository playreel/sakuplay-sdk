import { readFile } from 'node:fs/promises';
import type { Client, DeviceAuthorization, Session } from '@sakuplay/api-client';
import { refusalOf } from '@sakuplay/api-client';
import type { GlobalOptions } from './api.js';
import { browserSession } from './browser-login.js';
import { asPlayer, clientFor, resolveApiUrl, withBearer } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';
import { refusalFromResponse } from './uploads.js';
import type { StoredSession } from './session-store.js';
import { deleteSession, readSession, writeSession } from './session-store.js';

const slowDownSeconds = 5;

interface Polling {
  io: Io;
  client: Client;
  device: DeviceAuthorization;
}

async function pollUntilApproved(
  { io, client, device }: Polling,
  interval: number,
  waited: number,
): Promise<Session> {
  if (waited >= device.expiresIn) {
    throw new CliRefusal('expired_token', 'The sign-in code expired. Run `sakuplay login` again.');
  }
  await io.sleep(interval * 1000);
  try {
    return await client.pollDeviceAuthorization({ deviceCode: device.deviceCode });
  } catch (error) {
    const code = refusalOf(error)?.code;
    if (code !== 'authorization_pending' && code !== 'slow_down') throw error;
    const next = code === 'slow_down' ? interval + slowDownSeconds : interval;
    return pollUntilApproved({ io, client, device }, next, waited + interval);
  }
}

async function waitForApproval(io: Io, apiUrl: string): Promise<Session> {
  const client = clientFor(io, apiUrl);
  const device = await client.startDeviceAuthorization();
  io.stderr(
    `Open ${device.verificationUriComplete}\nand confirm the code ${device.userCode} to sign in.\nWaiting for confirmation...\n`,
  );
  return pollUntilApproved({ io, client, device }, device.interval, 0);
}

export interface LoginOptions {
  browser: boolean;
  port: string | undefined;
}

function callbackPort(raw: string | undefined): number {
  if (raw === undefined) return 0;
  const port = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!(port >= 0 && port <= 65_535)) {
    throw new CliRefusal('usage', 'Pass --port as a TCP port number (0 picks a free one).', 2);
  }
  return port;
}

export async function login(
  io: Io,
  options: GlobalOptions,
  { browser, port }: LoginOptions,
): Promise<unknown> {
  if (port !== undefined && !browser) {
    throw new CliRefusal('usage', '--port only applies to `sakuplay login --browser`.', 2);
  }
  const previous = await readSession(io.configDir).catch((error: unknown) => {
    if (error instanceof CliRefusal && error.code === 'session_corrupt') return undefined;
    throw error;
  });
  const apiUrl = resolveApiUrl(io, options, previous);
  const session = browser
    ? await browserSession(io, apiUrl, callbackPort(port))
    : await waitForApproval(io, apiUrl);
  await writeSession(io.configDir, { apiUrl, ...session });
  return clientFor(io, apiUrl, session.accessToken).getMe();
}

async function finishDeletion(client: Client): Promise<void> {
  if (!(await client.deleteMe({ confirmation: 'delete' })).deleted) await finishDeletion(client);
}

export async function deleteAccount(io: Io, options: GlobalOptions, confirmed: boolean) {
  if (!confirmed) throw new CliRefusal('usage', 'Pass --yes to confirm account deletion.', 2);
  await asPlayer(io, options, finishDeletion);
  if (!options.apiKeyStdin && !io.env.SAKUPLAY_API_KEY_FILE) await deleteSession(io.configDir);
  return { deleted: true };
}

async function endSession(io: Io, { apiUrl, refreshToken }: StoredSession): Promise<void> {
  await clientFor(io, apiUrl)
    .endSession({ refreshToken })
    .catch(() => undefined);
}

export async function logout(io: Io): Promise<unknown> {
  const session = await readSession(io.configDir).catch(() => undefined);
  const signedOut = await deleteSession(io.configDir);
  if (session) await endSession(io, session);
  return { signedOut };
}

export function whoami(io: Io, options: GlobalOptions): Promise<unknown> {
  return asPlayer(io, options, (client) => client.getMe());
}

export function createApiKey(io: Io, options: GlobalOptions, name: string): Promise<unknown> {
  return asPlayer(io, options, (client) => client.createApiKey({ name }));
}

export function listApiKeys(io: Io, options: GlobalOptions): Promise<unknown> {
  return asPlayer(io, options, (client) => client.listApiKeys());
}

export function revokeApiKey(io: Io, options: GlobalOptions, apiKeyId: string): Promise<unknown> {
  return asPlayer(io, options, (client) => client.revokeApiKey({ apiKeyId }));
}

export function setBio(io: Io, options: GlobalOptions, bio: string | null): Promise<unknown> {
  return asPlayer(io, options, (client) => client.updateMe({ bio }));
}

export function setDisplayName(
  io: Io,
  options: GlobalOptions,
  displayName: string | null,
): Promise<unknown> {
  return asPlayer(io, options, (client) => client.updateMe({ displayName }));
}

async function guestToken(io: Io, options: GlobalOptions, file: string | undefined) {
  if (file === undefined) {
    throw new CliRefusal('usage', 'Pass the guest token with --guest-token-file <path|->.', 2);
  }
  if (file === '-' && options.apiKeyStdin) {
    throw new CliRefusal(
      'usage',
      'Only one of --api-key-stdin and --guest-token-file - may read stdin.',
      2,
    );
  }
  try {
    return (file === '-' ? await io.readStdin() : await readFile(file, 'utf8')).trim();
  } catch (error) {
    throw new CliRefusal(
      'guest_token_file_unreadable',
      `Cannot read ${file}: ${(error as Error).message}`,
    );
  }
}

export async function mergeGuest(
  io: Io,
  options: GlobalOptions,
  file: string | undefined,
): Promise<unknown> {
  const token = await guestToken(io, options, file);
  return asPlayer(io, options, (client) => client.mergeGuest({ token }));
}

export async function setAvatar(io: Io, options: GlobalOptions, path: string): Promise<unknown> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await readFile(path));
  } catch (error) {
    throw new CliRefusal('avatar_unreadable', `Cannot read ${path}: ${(error as Error).message}`);
  }
  return withBearer(io, options, async ({ apiUrl, token }) => {
    let response: Response;
    try {
      response = await io.fetch(`${apiUrl.replace(/\/+$/, '')}/me/avatar`, {
        method: 'PUT',
        headers: { 'content-type': 'image/jpeg', authorization: `Bearer ${token}` },
        body: bytes,
      });
    } catch (error) {
      throw new CliRefusal(
        'avatar_upload_failed',
        `The upload failed: ${(error as Error).message}`,
      );
    }
    if (!response.ok) throw await refusalFromResponse(response, 'avatar_upload_failed');
    return response.json();
  });
}

export function clearAvatar(io: Io, options: GlobalOptions): Promise<unknown> {
  return asPlayer(io, options, (client) => client.deleteAvatar());
}
