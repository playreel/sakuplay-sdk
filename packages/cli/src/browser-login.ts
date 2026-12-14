import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import type { Client, Session } from '@sakuplay/api-client';
import { refusalOf } from '@sakuplay/api-client';
import { clientFor } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

export const browserLoginTimeoutMs = 5 * 60_000;
const callbackPath = '/callback';
const textPlain = { 'content-type': 'text/plain; charset=utf-8' };

interface Callback {
  query: URLSearchParams;
  reply(status: number, text: string): Promise<void>;
}

function pkce() {
  const codeVerifier = randomBytes(32).toString('base64url');
  return {
    codeVerifier,
    codeChallenge: createHash('sha256').update(codeVerifier).digest('base64url'),
    state: randomBytes(16).toString('base64url'),
  };
}

function waitForCallback(server: Server, state: string): Promise<Callback> {
  return new Promise((resolve) => {
    server.on('request', (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== callbackPath || url.searchParams.get('state') !== state) {
        res.writeHead(404, textPlain).end('Not this sign-in.');
        return;
      }
      resolve({
        query: url.searchParams,
        reply: (status, text) =>
          new Promise((done) => {
            res.writeHead(status, textPlain).end(text, done);
          }),
      });
    });
  });
}

async function timedOut(signal: AbortSignal): Promise<never> {
  await setTimeout(browserLoginTimeoutMs, undefined, { signal });
  throw new CliRefusal(
    'login_timeout',
    'Nobody finished the browser sign-in in time. Run `sakuplay login --browser` again.',
  );
}

function codeFrom(query: URLSearchParams): string {
  const error = query.get('error');
  if (error) {
    throw new CliRefusal(
      error === 'access_denied' ? 'access_denied' : 'authorization_failed',
      `The browser sign-in failed: ${error}.`,
    );
  }
  const code = query.get('code');
  if (!code) throw new CliRefusal('authorization_failed', 'The sign-in redirect carried no code.');
  return code;
}

function exchange(client: Client, query: URLSearchParams, codeVerifier: string): Promise<Session> {
  const code = codeFrom(query);
  return client.exchangeAuthorizationCode({ code, codeVerifier }).catch((error: unknown) => {
    if (refusalOf(error)?.code !== 'invalid_grant') throw error;
    throw new CliRefusal(
      'invalid_grant',
      'The sign-in code was refused. Run `sakuplay login --browser` again.',
    );
  });
}

async function listen(server: Server, port: number): Promise<number> {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening').catch((error: unknown) => {
    throw new CliRefusal(
      'port_unavailable',
      `Cannot listen on 127.0.0.1:${port}: ${(error as Error).message}`,
    );
  });
  const address = server.address();
  return typeof address === 'object' && address ? address.port : port;
}

export async function browserSession(
  io: Io,
  apiUrl: string,
  callbackPort: number,
): Promise<Session> {
  const server = createServer();
  const deadline = new AbortController();
  try {
    const redirectUri = `http://127.0.0.1:${await listen(server, callbackPort)}${callbackPath}`;
    const { codeVerifier, codeChallenge, state } = pkce();
    const client = clientFor(io, apiUrl);
    const callback = waitForCallback(server, state);
    const { authorizationUrl } = await client.startAuthorization({
      redirectUri,
      codeChallenge,
      state,
    });
    io.stderr(
      `Open ${authorizationUrl}\nin your browser to sign in.\nWaiting for the redirect to ${redirectUri} ...\n`,
    );
    const { query, reply } = await Promise.race([callback, timedOut(deadline.signal)]);
    try {
      const session = await exchange(client, query, codeVerifier);
      await reply(200, 'Signed in to SakuPlay. Return to the terminal.');
      return session;
    } catch (error) {
      const reason = error instanceof CliRefusal ? error.code : 'unavailable';
      await reply(400, `Sign-in failed: ${reason}.`);
      throw error;
    }
  } finally {
    deadline.abort();
    server.close();
    server.closeAllConnections();
  }
}
