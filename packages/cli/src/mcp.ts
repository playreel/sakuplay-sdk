import { genres } from '@sakuplay/game-lint';
import type { Io } from './io.js';
import { creatorTools } from './mcp-creator-tools.js';
import type { Field, Tool } from './mcp-tool.js';
import { annotationsOf, flags, gameId, maybe, s, text, whole } from './mcp-tool.js';
import { previewTools } from './preview.js';
import { toCliRefusal } from './refusal.js';
import { run, usage } from './run.js';

export const creatorGuide = `SakuPlay is a vertical feed of short Reels; each Reel opens a playable HTML5 Game.

Make a Game:
If you already have an HTML Game, call games_port with the source and a new output directory first.
1. A directory with index.html and sakuplay.json: {"title": "...", "orientation": "portrait", "genre": "puzzle"}. genre is required and one of: ${genres.join(', ')}. Everything is loaded from the directory itself by relative paths: no external URLs, no inline <script>, <style>, style= or on...= attributes, no data:/blob: URLs, no fetch, workers, eval or alert (the Game CSP blocks them).
2. Optional SDK (sdk: 1 in sakuplay.json): sakuplay.ready(), sakuplay.round.end({ score }), sakuplay.data.load()/save(), sakuplay.stats.increment(key, by), declared under "data" (save schema, stats counters, leaderboards).
3. Run games_lint on the directory until it passes, and fix its warnings unless the flagged code never runs.
4. Record a portrait Intro Reel (MP4, 5-60s, at most 720x1280 and 20MB) and run games_publish with the directory and the video. It prints the shareUrl.

Manage what you published (only the signed-in Creator's own content):
- See: games_list, games_insights (plays by day, likes, comments, bookmarks, followers), reels_mine, comments_received.
- Promo video: reels_publish with intro: true uploads a new video and makes it the Intro Reel; games_set_intro switches between Reels.
- Offline and back: games_hide and games_unhide.
- Permanent: games_delete, reels_delete, comments_remove and account_delete cannot be undone. Ask the Creator before each one, then pass confirmation: "delete".
- A published Game's title, text and code never change; publish a new Game instead.

Sign-in: run \`sakuplay login\` in a terminal once, or set SAKUPLAY_API_KEY_FILE to a file holding an API key; these tools use it.

Full docs for agents: https://sakuplay.app/llms.txt

The CLI reference:
${usage}`;

export const mcpTools: readonly Tool[] = [
  {
    name: 'sakuplay_guide',
    effect: 'read',
    description: 'How to make, check and publish a SakuPlay Game, and the full CLI reference.',
    fields: {},
    argv: () => [],
  },
  {
    name: 'whoami',
    effect: 'read',
    description: 'The signed-in Player. Fails with not_signed_in until `sakuplay login`.',
    fields: {},
    argv: () => ['whoami'],
  },
  {
    name: 'account_delete',
    effect: 'delete',
    description:
      'PERMANENT, cannot be undone: delete the signed-in account with all its Games. Only after the Creator confirms.',
    fields: { confirmation: text('Enter delete to confirm permanent account deletion.') },
    argv: (args) =>
      args.confirmation === 'delete' ? ['account', 'delete', '--yes'] : ['account', 'delete'],
  },
  {
    name: 'games_lint',
    effect: 'read',
    description:
      'Run Static Review on a Game directory locally; lists every problem, plus warnings that do not fail it.',
    fields: { dir: text('Path to the Game directory.') },
    argv: (args) => ['games', 'lint', '--', s(args.dir)],
  },
  {
    name: 'games_preview',
    effect: 'write',
    description:
      'Start a local Game preview. Open the returned URL to play and produce diagnostic events.',
    fields: {
      dir: text('Path to the Game directory.'),
      port: maybe(whole('Local Host port. Default: a free port.')),
    },
  },
  {
    name: 'games_preview_events',
    effect: 'read',
    description: 'Drain up to 100 recent SDK, console, CSP and reload events from the preview.',
    fields: {},
  },
  {
    name: 'games_preview_stop',
    effect: 'write',
    description: 'Stop the local Game preview.',
    fields: {},
  },
  {
    name: 'games_port',
    effect: 'write',
    description:
      'Port a local HTML Game and return its changes, review items and Static Review results.',
    fields: {
      src: text('Path to a directory, ZIP archive or standalone HTML file.'),
      out: text('Path to the new output directory.'),
      fetch: maybe({
        type: 'boolean',
        description: 'Allow downloading HTTPS scripts and stylesheets from CDN URLs in the source.',
      }),
    },
    argv: (args) => [
      'games',
      'port',
      '--json',
      ...(args.fetch === true ? ['--fetch'] : []),
      '--',
      s(args.src),
      s(args.out),
    ],
  },
  {
    name: 'games_publish',
    effect: 'write',
    description:
      'Zip a Game directory, upload it with its Intro Reel (and poster), and publish it. Prints gameId, shareUrl, gameUrl and reelId.',
    fields: {
      dir: text('Path to the Game directory.'),
      video: text('Path to the Intro Reel video.'),
      poster: maybe(text('Path to a JPEG poster; defaults to a frame of the video.')),
      title: maybe(text('Overrides the Manifest title.')),
    },
    argv: (args) => [
      ...flags(args, ['video', 'poster', 'title']),
      'games',
      'publish',
      '--',
      s(args.dir),
    ],
  },
  {
    name: 'games_list',
    effect: 'read',
    description: 'Your Games and Drafts, newest first.',
    fields: {},
    argv: () => ['games', 'list'],
  },
  {
    name: 'games_show',
    effect: 'read',
    description: 'One of your Games.',
    fields: { gameId },
    argv: (args) => ['games', 'show', '--', s(args.gameId)],
  },
  {
    name: 'games_share',
    effect: 'read',
    description: 'What the share page /g/<gameId> shows (no sign-in needed).',
    fields: { gameId },
    argv: (args) => ['games', 'share', '--', s(args.gameId)],
  },
  {
    name: 'games_search',
    effect: 'read',
    description:
      'Listed Games whose title, description or Creator name holds the words, most played first (no sign-in needed).',
    fields: {
      query: maybe(text('Words to look for.')),
      genre: maybe(text('Only Games of this genre.')),
      sort: maybe(
        text(
          'popular (default, all-time plays), today, week (last 7 days), rising (gain over the week before) or new.',
        ),
      ),
      games: maybe(text('Comma-separated gameIds, at most 30: only these Games.')),
      limit: maybe(whole('Games per page, at most 48.')),
      cursor: maybe(text('nextCursor of the last page.')),
    },
    argv: (args) => [
      ...flags(args, ['genre', 'sort', 'games', 'limit', 'cursor']),
      'games',
      'search',
      '--',
      ...(args.query === undefined ? [] : [s(args.query)]),
    ],
  },
  {
    name: 'collections_list',
    effect: 'read',
    description: 'The published editor collections, in order, with their listed Games.',
    fields: {},
    argv: () => ['collections'],
  },
  {
    name: 'games_bookmark',
    effect: 'write',
    description: 'Save a listed Game for the signed-in Player to come back to.',
    fields: { gameId },
    argv: (args) => ['games', 'bookmark', '--', s(args.gameId)],
  },
  {
    name: 'games_unbookmark',
    effect: 'write',
    description: "Take a Game off the signed-in Player's saved list.",
    fields: { gameId },
    argv: (args) => ['games', 'unbookmark', '--', s(args.gameId)],
  },
  {
    name: 'players_follow',
    effect: 'write',
    description: 'Follow a Creator as the signed-in Player.',
    fields: { playerId: text("The Creator's Player id (UUID).") },
    argv: (args) => ['players', 'follow', '--', s(args.playerId)],
  },
  {
    name: 'players_unfollow',
    effect: 'write',
    description: 'Stop following a Creator.',
    fields: { playerId: text("The Creator's Player id (UUID).") },
    argv: (args) => ['players', 'unfollow', '--', s(args.playerId)],
  },
  {
    name: 'players_following',
    effect: 'read',
    description: 'The Creators the signed-in Player follows, newest first.',
    fields: {
      limit: maybe(whole('Creators per page, at most 48.')),
      cursor: maybe(text('nextCursor of the last page.')),
    },
    argv: (args) => [...flags(args, ['limit', 'cursor']), 'players', 'following'],
  },
  {
    name: 'games_following',
    effect: 'read',
    description: 'Listed Games by the Creators the signed-in Player follows, newest first.',
    fields: {
      limit: maybe(whole('Games per page, at most 48.')),
      cursor: maybe(text('nextCursor of the last page.')),
    },
    argv: (args) => [...flags(args, ['limit', 'cursor']), 'games', 'following'],
  },
  {
    name: 'actions_push',
    effect: 'write',
    description:
      'Deliver up to 50 actions a Player took while offline. A like, saved Game, follow or block states the wanted end state; a comment, report or Play is stored once, so sending the same batch again changes nothing.',
    fields: {
      actions: text(
        'A JSON array of { id, kind, target, ... }: reel.like (reelId), game.bookmark (gameId) or creator.follow (playerId) with want; comment.post (gameId) with body; reel.report (reelId) with reason; player.block (playerId) with want; play.record (playId) with reel and want (qualified).',
      ),
    },
    argv: (args) => ['actions', 'push', '--data', s(args.actions)],
  },
  {
    name: 'games_bookmarks',
    effect: 'read',
    description: "The signed-in Player's saved Games, newest first.",
    fields: {
      limit: maybe(whole('Games per page, at most 48.')),
      cursor: maybe(text('nextCursor of the last page.')),
    },
    argv: (args) => [...flags(args, ['limit', 'cursor']), 'games', 'bookmarks'],
  },
  {
    name: 'games_poster',
    effect: 'overwrite',
    description:
      "Upload only the poster (a JPEG) of a Draft's Intro Reel. For a published Game, use reels_publish with intro.",
    fields: { gameId, file: text('Path to the JPEG.') },
    argv: (args) => ['games', 'poster', '--', s(args.gameId), s(args.file)],
  },
  {
    name: 'feed',
    effect: 'read',
    description: 'One page of the Feed (no sign-in needed).',
    fields: {
      limit: maybe(whole('Reels per page, at most 30.')),
      cursor: maybe(text('nextCursor of the last page.')),
      genre: maybe(text('Only Games of this genre.')),
      'game-id': maybe(text('Only Reels for this Game.')),
      'creator-id': maybe(text('Only Reels for Games by this Creator.')),
    },
    argv: (args) => [...flags(args, ['limit', 'cursor', 'genre', 'game-id', 'creator-id']), 'feed'],
  },
  {
    name: 'genres',
    effect: 'read',
    description:
      'Every Genre a Game can declare, with its count of listed Games (0 when none yet).',
    fields: {},
    argv: () => ['genres'],
  },
  {
    name: 'creators_show',
    effect: 'read',
    description: 'A Creator Profile: name, bio and published Games.',
    fields: { playerId: text('The Creator Player id.') },
    argv: (args) => ['creators', 'show', '--', s(args.playerId)],
  },
  {
    name: 'profile_set_name',
    effect: 'overwrite',
    description: 'Set your display name (1-20 characters).',
    fields: { name: text('The display name.') },
    argv: (args) => ['profile', 'set-name', '--', s(args.name)],
  },
  {
    name: 'profile_set_bio',
    effect: 'overwrite',
    description: 'Set the bio on your Creator Profile (at most 300 characters).',
    fields: { bio: text('The bio.') },
    argv: (args) => ['profile', 'set-bio', '--', s(args.bio)],
  },
  {
    name: 'profile_set_avatar',
    effect: 'overwrite',
    description: 'Set your avatar from a square JPEG of at most 100KB.',
    fields: { file: text('Path to the JPEG.') },
    argv: (args) => ['profile', 'set-avatar', '--', s(args.file)],
  },
  {
    name: 'games_scores_top',
    effect: 'read',
    description: 'A leaderboard page of a Game.',
    fields: {
      gameId,
      leaderboard: text('A leaderboard key from the Manifest.'),
      limit: maybe(whole('Entries, at most 100.')),
      start: maybe(whole('First rank.')),
      range: maybe(text('global or around.')),
      period: maybe(text('all (default), day, week or month.')),
    },
    argv: (args) => [
      ...flags(args, ['limit', 'start', 'range', 'period']),
      'games',
      'scores',
      'top',
      '--',
      s(args.gameId),
      s(args.leaderboard),
    ],
  },
  {
    name: 'games_data_load',
    effect: 'read',
    description: "The signed-in Player's Save for a Game.",
    fields: { gameId },
    argv: (args) => ['games', 'data', 'load', '--', s(args.gameId)],
  },
  {
    name: 'games_data_save',
    effect: 'overwrite',
    description: "Replace the signed-in Player's Save; the API checks it against the Manifest.",
    fields: { gameId, data: { type: 'json', description: 'The Save, any JSON value.' } },
    argv: (args) => [
      `--data=${JSON.stringify(args.data)}`,
      'games',
      'data',
      'save',
      '--',
      s(args.gameId),
    ],
  },
  {
    name: 'games_data_sync',
    effect: 'overwrite',
    description:
      "Exchange one device's Game Data changes with the signed-in Player's account. A numbered batch takes its sequence once, parts the Manifest refuses come back under batch.refused, and the last Save the account accepts wins.",
    fields: {
      gameId,
      stream: text('A UUID naming this installation.'),
      base: maybe(whole('The revision of the last answer; default 0.')),
      seq: maybe(whole('The number of the batch to send: 1, 2, 3 within the stream.')),
      save: maybe({ type: 'json', description: 'With seq: the newest Save, any JSON value.' }),
      stats: maybe(text('With seq: a JSON object of steps to add, like {"coins":3}.')),
    },
    argv: (args) => [
      ...flags(args, ['stream', 'base', 'seq', 'stats']),
      ...(args.save === undefined ? [] : [`--data=${JSON.stringify(args.save)}`]),
      'games',
      'data',
      'sync',
      '--',
      s(args.gameId),
    ],
  },
  {
    name: 'games_stats_show',
    effect: 'read',
    description: "The signed-in Player's counters (Manifest data.stats) for a Game.",
    fields: { gameId },
    argv: (args) => ['games', 'stats', 'show', '--', s(args.gameId)],
  },
  {
    name: 'games_stats_add',
    effect: 'write',
    description: 'Add to one of the signed-in Player counters.',
    fields: { gameId, key: text('The counter key.'), by: maybe(whole('How much; default 1.')) },
    argv: (args) => [
      ...flags(args, ['by']),
      'games',
      'stats',
      'add',
      '--',
      s(args.gameId),
      s(args.key),
    ],
  },
  ...creatorTools,
];

function inputSchema(fields: Record<string, Field>) {
  const properties = Object.fromEntries(
    Object.entries(fields).map(([name, { type, description }]) => [
      name,
      type === 'json' ? { description } : { type, description },
    ]),
  );
  const required = Object.entries(fields)
    .filter(([, field]) => !field.optional)
    .map(([name]) => name);
  return { type: 'object', properties, required, additionalProperties: false };
}

function argumentProblem(tool: Tool, args: Record<string, unknown>): string | undefined {
  for (const name of Object.keys(args)) {
    if (!(name in tool.fields)) return `Unknown argument ${name}.`;
  }
  for (const [name, field] of Object.entries(tool.fields)) {
    const value = args[name];
    if (value === undefined) {
      if (!field.optional) return `Missing argument ${name}.`;
      continue;
    }
    if (field.type === 'string' && typeof value !== 'string') return `${name} must be a string.`;
    if (field.type === 'integer' && !Number.isInteger(value))
      return `${name} must be a whole number.`;
    if (field.type === 'boolean' && typeof value !== 'boolean')
      return `${name} must be true or false.`;
  }
  return undefined;
}

interface ToolResult {
  content: { type: 'text'; text: string }[];
  isError?: true;
}

const failed = (message: string): ToolResult => ({
  content: [{ type: 'text', text: message }],
  isError: true,
});

async function callTool(
  io: Io,
  name: unknown,
  args: unknown,
  preview?: ReturnType<typeof previewTools>,
): Promise<ToolResult> {
  const tool = mcpTools.find((candidate) => candidate.name === name);
  if (!tool) return failed(`Unknown tool ${String(name)}.`);
  const given = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const problem = argumentProblem(tool, given);
  if (problem) return failed(problem);
  if (tool.effect === 'delete' && given.confirmation !== 'delete') {
    return failed(
      JSON.stringify({
        code: 'confirmation_required',
        message: `${tool.name} cannot be undone. Ask the Creator, then pass confirmation: "delete".`,
      }),
    );
  }
  if (tool.name === 'sakuplay_guide') return { content: [{ type: 'text', text: creatorGuide }] };
  if (!tool.argv) {
    if (!preview) return failed('Preview requires a running MCP session.');
    try {
      const result =
        tool.name === 'games_preview'
          ? await preview.start(s(given.dir), given.port === undefined ? undefined : s(given.port))
          : tool.name === 'games_preview_events'
            ? preview.events()
            : await preview.stop();
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (error) {
      return failed(JSON.stringify(toCliRefusal(error)));
    }
  }
  let stdout = '';
  let stderr = '';
  const exitCode = await run(tool.argv(given), {
    ...io,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
    readStdin: async () => '',
  });
  if (exitCode === 0) return { content: [{ type: 'text', text: stdout.trim() }] };
  const failure = failed(stderr.trim().split('\n').at(-1) ?? `sakuplay exited with ${exitCode}`);
  if (tool.name === 'games_port' && stdout.trim()) {
    failure.content.unshift({ type: 'text', text: stdout.trim() });
  }
  return failure;
}

export const mcpProtocolVersions = ['2025-06-18', '2025-03-26', '2024-11-05'];

interface RpcRequest {
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

function reply(id: RpcRequest['id'], result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function rpcError(id: RpcRequest['id'], code: number, message: string) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

async function answer(
  io: Io,
  request: RpcRequest,
  version: string,
  preview?: ReturnType<typeof previewTools>,
): Promise<unknown> {
  const { id, method, params = {} } = request;
  if (method === 'initialize') {
    const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
    return reply(id, {
      protocolVersion: mcpProtocolVersions.includes(asked) ? asked : mcpProtocolVersions[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'sakuplay', version },
      instructions:
        'Call sakuplay_guide first to learn how to make, publish and manage SakuPlay Games.',
    });
  }
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') {
    return reply(id, {
      tools: mcpTools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: inputSchema(tool.fields),
        annotations: annotationsOf(tool.effect),
      })),
    });
  }
  if (method === 'tools/call')
    return reply(id, await callTool(io, params.name, params.arguments, preview));
  return rpcError(id, -32601, `Method not found: ${String(method)}`);
}

export async function handleMcpLine(
  io: Io,
  line: string,
  version = '0.0.0',
  preview?: ReturnType<typeof previewTools>,
): Promise<string | undefined> {
  if (line.trim() === '') return undefined;
  let request: RpcRequest;
  try {
    request = JSON.parse(line) as RpcRequest;
  } catch {
    return JSON.stringify(rpcError(null, -32700, 'Parse error'));
  }
  if (typeof request !== 'object' || request === null) {
    return JSON.stringify(rpcError(null, -32600, 'Invalid Request'));
  }
  if (request.id === undefined) return undefined;
  return JSON.stringify(await answer(io, request, version, preview));
}

export async function serveMcp(
  io: Io,
  lines: AsyncIterable<string>,
  write: (line: string) => void,
): Promise<void> {
  const preview = previewTools(io);
  async function serve(line: string): Promise<void> {
    const answered = await handleMcpLine(io, line, undefined, preview);
    if (answered !== undefined) write(`${answered}\n`);
  }
  const pending: Promise<void>[] = [];
  try {
    for await (const line of lines) pending.push(serve(line));
    await Promise.all(pending);
  } finally {
    await preview.stop();
  }
}
