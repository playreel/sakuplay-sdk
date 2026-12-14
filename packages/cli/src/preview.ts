import { createHash, randomUUID } from 'node:crypto';
import { watch } from 'node:fs';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { resolve, join } from 'node:path';
import { createGameBridge, type GameDataApi } from '@sakuplay/game-bridge';
import { securityHeaders } from '@sakuplay/game-protocol/security-headers';
import { indexPath, manifestPath, parseManifest, type Manifest } from '@sakuplay/game-lint';
import { contentTypeFor, isSafePackagePath } from '@sakuplay/game-lint/paths';
import { capsuleRect, parseGameMessage } from '@sakuplay/game-protocol';
import type { Io } from './io.js';
import { gameObserver, hostScript, previewCss, previewPage } from './preview-page.js';
import { CliRefusal } from './refusal.js';

const loopback = '127.0.0.1';
const observerPath = '/.sakuplay-preview.js';
const eventBytes = 256 * 1024;

type PreviewEvent =
  | { kind: 'listening'; url: string; savePath: string }
  | { kind: 'sdk'; method: string; fraction?: number; score?: number; error?: string }
  | { kind: 'csp'; directive: string; blocked: string; source: string; line: number }
  | { kind: 'console'; level: string; message: string }
  | { kind: 'reload'; revision: number };

type Emit = (event: PreviewEvent) => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function display(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, 2048) : '';
}

function observation(raw: unknown): PreviewEvent | undefined {
  if (!isRecord(raw) || !isRecord(raw.preview)) return undefined;
  const event = raw.preview;
  if (event.kind === 'csp') {
    return {
      kind: 'csp',
      directive: display(event.directive),
      blocked: display(event.blocked),
      source: display(event.source),
      line: typeof event.line === 'number' ? event.line : 0,
    };
  }
  if (event.kind === 'console') {
    return { kind: 'console', level: display(event.level), message: display(event.message) };
  }
  return undefined;
}

async function requestBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    if (!Buffer.isBuffer(chunk)) return undefined;
    length += chunk.length;
    if (length > eventBytes) {
      request.resume();
      return undefined;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined;
  }
}

function respond(
  response: ServerResponse,
  status: number,
  body: string | Buffer,
  contentType = 'text/plain; charset=utf-8',
  headers: Record<string, string> = {},
) {
  response.writeHead(status, {
    ...headers,
    'content-type': contentType,
    'cache-control': 'no-store',
  });
  response.end(body);
}

function listen(server: Server, port: number): Promise<string> {
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, loopback, () => {
      server.off('error', fail);
      const address = server.address();
      if (address && typeof address === 'object') done(`http://${loopback}:${address.port}`);
      else fail(new Error('Preview did not bind a TCP port.'));
    });
  });
}

async function regularFile(root: string, path: string): Promise<string | undefined> {
  if (!isSafePackagePath(path) || /[:*?"<>|]/.test(path)) return undefined;
  const [segment, ...rest] = path.split('/');
  if (!segment || segment.startsWith('.') || /[ .]$/.test(segment)) return undefined;
  const file = join(root, segment);
  const info = await lstat(file).catch(() => undefined);
  if (rest.length) return info?.isDirectory() ? regularFile(file, rest.join('/')) : undefined;
  if (!info?.isFile()) return undefined;
  const resolved = await realpath(file).catch(() => undefined);
  return resolved === file ? file : undefined;
}

function withObserver(html: string): string {
  const prefix = /^\uFEFF?\s*(?:<!doctype[^>]*>)?/i.exec(html)?.[0] ?? '';
  return `${prefix}<script src="${observerPath}"></script>${html.slice(prefix.length)}`;
}

async function serveGame(
  request: IncomingMessage,
  response: ServerResponse,
  context: { root: string; gameOrigin: string; hostOrigin: string },
) {
  const { root, gameOrigin, hostOrigin } = context;
  const headers = securityHeaders(hostOrigin);
  if (request.headers.host !== new URL(gameOrigin).host || !request.url?.startsWith('/')) {
    return respond(response, 403, '', undefined, headers);
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return respond(response, 405, '', undefined, { ...headers, allow: 'GET, HEAD' });
  }
  const raw = request.url.split('?')[0] ?? '';
  const mediaType = 'text/javascript; charset=utf-8';
  const head = request.method === 'HEAD';
  if (raw === observerPath)
    return respond(response, 200, head ? '' : gameObserver, mediaType, headers);
  let path: string;
  try {
    path = decodeURIComponent(raw.slice(1));
  } catch {
    return respond(response, 404, '', undefined, headers);
  }
  const file = await regularFile(root, raw.endsWith('/') ? path + indexPath : path);
  if (!file) return respond(response, 404, '', undefined, headers);
  const body = head ? '' : await readFile(file);
  const type = contentTypeFor(file);
  const content = !head && type.startsWith('text/html') ? withObserver(body.toString()) : body;
  respond(response, 200, content, type, headers);
}

function deviceSave(savePath: string) {
  return {
    read: () =>
      readFile(savePath, 'utf8').catch((error: unknown) => {
        if (isRecord(error) && error.code === 'ENOENT') return undefined;
        throw error;
      }),
    async write(_gameId: string, json: string) {
      await mkdir(resolve(savePath, '..'), { recursive: true, mode: 0o700 });
      const temporary = `${savePath}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, json, { flag: 'wx', mode: 0o600 });
        await rename(temporary, savePath);
      } finally {
        await rm(temporary, { force: true });
      }
    },
  };
}

async function unavailable(): Promise<never> {
  throw new Error('Preview data is available only on this computer.');
}

function previewBridge(manifest: Manifest, savePath: string) {
  const leaderboards = manifest.data?.leaderboards ?? [];
  const api: GameDataApi = {
    submitScore: unavailable,
    getLeaderboard: async ({ leaderboard }) => ({
      leaderboard,
      order: leaderboards.find(({ key }) => key === leaderboard)?.order ?? 'desc',
      players: 0,
      entries: [],
    }),
    getGamePlayer: unavailable,
    endRound: unavailable,
    loadSave: unavailable,
    writeSave: unavailable,
    getStats: unavailable,
    incrementStat: unavailable,
  };
  let width = 390;
  const bridge = createGameBridge({
    gameId: 'preview',
    data: {
      ...(manifest.data?.save ? { save: manifest.data.save } : {}),
      leaderboards,
    },
    signedIn: () => false,
    api,
    device: deviceSave(savePath),
    now: () => new Date(),
    describeError: () => ({
      code: 'internal_error',
      message: 'The preview could not read or write the local Save.',
    }),
    gameOver: () => {},
    layout: () => ({ menu: capsuleRect(width, 0) }),
  });
  return (raw: unknown, viewportWidth: number) => {
    width = viewportWidth;
    return bridge.receive(raw);
  };
}

async function handleEvent(
  request: IncomingMessage,
  response: ServerResponse,
  receive: ReturnType<typeof previewBridge>,
  emit: Emit,
) {
  const body = await requestBody(request);
  if (
    !isRecord(body) ||
    typeof body.width !== 'number' ||
    !Number.isInteger(body.width) ||
    body.width < 1 ||
    body.width > 430
  ) {
    return respond(response, 400, '');
  }
  const observed = observation(body.data);
  if (observed) emit(observed);
  const parsed = parseGameMessage(body.data);
  const reply = await receive(body.data, body.width);
  if (parsed.kind === 'message') {
    const { message } = parsed;
    emit({
      kind: 'sdk',
      method: message.type,
      ...(message.type === 'loadingProgress' ? { fraction: message.fraction } : {}),
      ...(message.type === 'round.end' ? { score: message.params.score } : {}),
      ...(reply && !reply.ok ? { error: reply.error.code } : {}),
    });
  }
  if (!reply) return respond(response, 204, '');
  respond(response, 200, JSON.stringify(reply), 'application/json');
}

async function packageRoot(dir: string) {
  const root = await realpath(dir).catch(() => undefined);
  const entry = root && (await regularFile(root, indexPath));
  const manifestFile = root && (await regularFile(root, manifestPath));
  if (!root || !entry || !manifestFile) {
    throw new CliRefusal(
      'preview_invalid_package',
      `Provide a Game Package with ${indexPath} and ${manifestPath}.`,
    );
  }
  const manifest = parseManifest(await readFile(manifestFile, 'utf8'));
  if (!manifest.ok) throw CliRefusal.fromProblems(manifest.problems);
  return { root, manifest: manifest.manifest };
}

export interface PreviewSession {
  url: string;
  savePath: string;
  close(): void;
}

export async function startPreview(options: {
  dir: string;
  port: number;
  configDir: string;
  emit: Emit;
}): Promise<PreviewSession> {
  const { root, manifest } = await packageRoot(options.dir);
  const key = createHash('sha256').update(root).digest('hex');
  const savePath = resolve(options.configDir, 'preview', `${key}.json`);
  const receive = previewBridge(manifest, savePath);
  const { emit } = options;
  let revision = 0;
  let hostOrigin = '';
  let gameOrigin = '';
  const host = createServer((request, response) => {
    if (request.headers.host !== new URL(hostOrigin).host) return respond(response, 403, '');
    if (request.url === '/event' && request.method === 'POST') {
      if (
        request.headers.origin !== hostOrigin ||
        request.headers['content-type'] !== 'application/json'
      ) {
        return respond(response, 403, '');
      }
      void handleEvent(request, response, receive, emit).catch(() => respond(response, 400, ''));
      return;
    }
    if (request.method !== 'GET') return respond(response, 405, '');
    if (request.url === '/preview.js') return respond(response, 200, hostScript, 'text/javascript');
    if (request.url === '/preview.css') return respond(response, 200, previewCss, 'text/css');
    if (request.url === '/revision') return respond(response, 200, String(revision));
    if (request.url !== '/') return respond(response, 404, '');
    return respond(
      response,
      200,
      previewPage(`${gameOrigin}/`, request.headers['accept-language']),
      'text/html; charset=utf-8',
    );
  });
  const game = createServer((request, response) => {
    void serveGame(request, response, { root, gameOrigin, hostOrigin }).catch(() =>
      respond(response, 404, '', undefined, securityHeaders(hostOrigin)),
    );
  });
  const watcher = watch(root, { recursive: true }, (_, filename) => {
    if (filename?.split(/[\\/]/).some((part) => part.startsWith('.'))) return;
    revision += 1;
    emit({ kind: 'reload', revision });
  });
  watcher.on('error', (error) => emit({ kind: 'console', level: 'error', message: error.message }));
  function close() {
    watcher.close();
    host.close();
    host.closeAllConnections();
    game.close();
    game.closeAllConnections();
  }
  try {
    gameOrigin = await listen(game, 0);
    hostOrigin = await listen(host, options.port);
    emit({ kind: 'listening', url: hostOrigin, savePath });
    return { url: hostOrigin, savePath, close };
  } catch (error) {
    close();
    throw new CliRefusal(
      'preview_listen_failed',
      error instanceof Error ? error.message : String(error),
    );
  }
}

function humanEvent(event: PreviewEvent): string {
  switch (event.kind) {
    case 'listening':
      return `Preview: ${event.url}\nSave: ${event.savePath}\n`;
    case 'sdk':
      return `SDK ${event.method}${event.fraction === undefined ? '' : ` ${event.fraction}`}${event.score === undefined ? '' : ` score=${event.score}`}${event.error ? ` (${event.error})` : ''}\n`;
    case 'csp':
      return `CSP ${JSON.stringify(event.directive)} blocked ${JSON.stringify(event.blocked)} (${JSON.stringify(event.source)}:${event.line})\n`;
    case 'console':
      return `Game ${JSON.stringify(event.level)}: ${JSON.stringify(event.message)}\n`;
    case 'reload':
      return `Game files changed (revision ${event.revision}).\n`;
  }
}

export function previewPort(port: string | undefined): number {
  if (port === undefined) return 0;
  const value = Number(port);
  if (!/^\d+$/.test(port) || !Number.isInteger(value) || value < 0 || value > 65535) {
    throw new CliRefusal('usage', 'Pass a --port between 0 and 65535.', 2);
  }
  return value;
}

export async function previewGame(io: Io, dir: string, port: string | undefined, json: boolean) {
  await startPreview({
    dir,
    port: previewPort(port),
    configDir: io.configDir,
    emit: (event) => io.stdout(json ? `${JSON.stringify(event)}\n` : humanEvent(event)),
  });
  return '';
}

export function previewTools(io: Io) {
  let active: Promise<PreviewSession> | undefined;
  const events: PreviewEvent[] = [];
  return {
    async start(dir: string, port: string | undefined) {
      if (active)
        throw new CliRefusal('preview_active', 'Stop the current preview before starting another.');
      events.length = 0;
      active = startPreview({
        dir,
        port: previewPort(port),
        configDir: io.configDir,
        emit(event) {
          events.push(event);
          if (events.length > 100) events.shift();
        },
      });
      try {
        const { url, savePath } = await active;
        return { url, savePath };
      } catch (error) {
        active = undefined;
        throw error;
      }
    },
    events: () => events.splice(0),
    async stop() {
      const stopping = active;
      if (!stopping) return { stopped: false };
      const session = await stopping.catch(() => undefined);
      session?.close();
      if (active === stopping) active = undefined;
      return { stopped: session !== undefined };
    },
  };
}
