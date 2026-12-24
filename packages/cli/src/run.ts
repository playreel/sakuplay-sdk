import { parseArgs } from 'node:util';
import { ban, purge, restore, takeDown, unban } from './admin.js';
import type { GlobalOptions } from './api.js';
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  login,
  logout,
  deleteAccount,
  mergeGuest,
  setBio,
  setAvatar,
  clearAvatar,
  setDisplayName,
  whoami,
} from './commands.js';
import { cliVersion, doctor } from './doctor.js';
import {
  anonymous,
  downloadReelFile,
  launchGame,
  listFeed,
  searchCatalog,
  shareGame,
  showCreator,
} from './feed.js';
import {
  dataCommand,
  playerCommand,
  roundsCommand,
  scoresCommand,
  statsCommand,
} from './game-data.js';
import { lintGame, listGames, publishGame, showGame, uploadPoster } from './games.js';
import { publishPlayReel } from './play-reels.js';
import { portGame } from './port.js';
import { previewGame } from './preview.js';
import { likedReels, likeReel, recordPlay } from './reels.js';
import { pushActions } from './actions.js';
import { bookmarkGame, listBookmarks } from './bookmarks.js';
import {
  deleteGame,
  deleteReel,
  hideGame,
  listMyReels,
  listReceivedComments,
  setIntroReel,
  showInsights,
} from './creator-desk.js';
import { deleteCollection, putCollection } from './collections.js';
import { followCreator, listFollowing, listFollowingGames } from './follows.js';
import { blockPlayer, dismissReport, listBlocks, listReports, reportReel } from './safety.js';
import {
  dismissCommentReport,
  listCommentReports,
  listComments,
  postComment,
  removeComment,
  reportComment,
} from './comments.js';
import type { Io } from './io.js';
import { CliRefusal, toCliRefusal } from './refusal.js';
import { updateSdk } from './sdk-update.js';

const secretPrefixes = ['prk_', 'prg_'];

export const usage = `Usage: sakuplay <command> [options]

Commands:
  doctor [--json]        Report CLI and Node versions, the credential in use and API reachability as JSON
  login                  Sign in with a WorkOS device code; stores the session in the user config dir
  login --browser [--port <n>]
                         Sign in through the browser instead (AuthKit, authorization code + PKCE);
                         listens for the redirect on http://127.0.0.1:<port>/callback (default: a
                         free port)
  logout                 End the session and remove it
  account delete --yes   Permanently delete the signed-in account
  mcp                    Run the SakuPlay MCP server on stdio for your agent (Claude Code, Cursor,
                         Codex): lint, publish, Feed, profile and Game Data tools over this
                         CLI's session. Add it with: claude mcp add sakuplay -- sakuplay mcp
  whoami                 Print the signed-in Player as JSON
  api-keys create        Create an API key (shown once) [--name <name>]
  api-keys list          Print your API keys, newest first: id, name and createdAt, never the key
  api-keys revoke <id>   Revoke an API key by its id; it stops working at once and for good
  guests create          Create a guest Player as a Host does for a signed-out device; prints its
                         token once (no sign-in needed). A guest token works only on Game Data
                         routes: pipe it to --api-key-stdin to play as that guest
  guests merge --guest-token-file <path|->
                         Merge that guest into the signed-in account, as a Host does after sign-in:
                         each leaderboard keeps the better score, the newer Save wins, and the
                         guest is deleted
  profile set-name <name>
                         Set your display name, shown on every leaderboard (1-20 characters; not
                         "Player XXXX" or "Guest XXXX")
  profile clear-name     Go back to the per-Game default name (Player XXXX)
  profile set-bio <text> Set the bio on your Creator Profile (at most 300 characters)
  profile clear-bio      Remove your bio
  profile set-avatar <file>
                         Set your avatar from a square JPEG of at most 100KB (about 256x256)
  profile clear-avatar   Remove your avatar
  creators show <playerId>
                         Print a Creator Profile: name, bio and published Games (no sign-in
                         needed)
  games lint <dir>       Run Static Review on a Game directory locally. Errors (problems) refuse,
                         like markup the Game CSP blocks; warnings (script patterns the CSP may
                         block, a stale SDK build) are listed in "warnings" and still exit 0
  games sdk update <dir> Write the CLI’s SDK build to generated/sakuplay-sdk.js in the Game Package
  games preview <dir> [--port <n>] [--json]
                         Run a local Game Host preview. --json streams SDK, console and CSP events.
  games port <src> <out> [--fetch] [--json]
                         Port an HTML Game from a folder, .zip or .html file and run games lint.
                         Accepts --out <dir> in place of the second argument. --fetch allows CDN downloads.
  games publish <dir> --video <file> [--poster <file>] [--title <title>]
                         Zip <dir> (dotfiles skipped, symlinks refused), upload it, the Intro Reel and
                         its poster, run the checks and publish; prints gameId, shareUrl, gameUrl and
                         reelId. The Intro Reel must be an MP4 (H.264, AAC audio if any, moov first),
                         portrait, at most 720x1280, 5-60s and 20MB; with ffmpeg on PATH any other
                         video is converted. The poster (a JPEG of at most 300KB) defaults to the
                         first frame, taken with ffmpeg. Refusals after the Draft exists carry its
                         gameId.
  games publish --game-id <id> [<dir>] [--video <file>] [--poster <file>]
                         Resume a Draft: re-upload whatever is given, then publish
  games poster <gameId> <file>
                         Upload only the poster (a JPEG of at most 300KB) of a Draft's Intro Reel
  games list             Print your Games and Drafts, newest first
  games show <gameId>    Print one of your Games (a Draft includes its upload URLs; a published
                         Game includes dataUse)
  games insights [gameId] [--days <n>]
                         Print how your published Games do: Qualified Plays in total, in the last
                         <n> UTC days (default 28, at most 90) and by day, likes, comments,
                         bookmarks and followers; with a gameId, that Game with each of its Reels
  games hide <gameId>    Take your published Game offline: off the Feed, its Share URL and play.
                         Everything is kept
  games unhide <gameId>  Put a Game you hid online again
  games set-intro <gameId> <reelId>
                         Make your published Play Reel the Game's Intro Reel; the earlier one
                         stays as a Play Reel. Prints previousReelId
  games delete <gameId> --yes
                         Delete your Game or Draft for good, with its files and every Reel of it.
                         Cannot be undone; games hide can
  games player <gameId>  Print the signed-in Player as the Game sees them: a per-Game id and a name
  games rounds end <gameId> <score> [--leaderboard <key>] [--top <n>] [--around <n>]
                         End a Round as the signed-in Player: record the score and print the
                         results a Game shows (best, rank, rank before, percentile, the top <n>
                         and <n> Players on each side of you)
  games scores submit <gameId> <score> [--leaderboard <key>]
                         Submit a score as the signed-in Player (default: the first leaderboard
                         the Manifest declares); prints best, rank, rank before and percentile
  games scores top <gameId> <leaderboard> [--limit <n>] [--start <rank>] [--range global|around]
                         [--period all|day|week|month] [--previous]
                         Print a leaderboard page (no sign-in needed; signed in, your entry has
                         "you": true and "me" holds your rank; --range around needs sign-in).
                         --period day|week|month reads the board for the current Asia/Tokyo
                         period (top 100); --previous reads the period before. Players appear as
                         per-Game ids and names
  games data load <gameId>
                         Print the signed-in Player's Save for the Game
  games data save <gameId> --data <json> | --data-file <path|->
                         Replace the Save; the API checks it against the Manifest (save_invalid,
                         save_too_large, save_not_declared)
  games data sync <gameId> --stream <uuid> [--base <revision>]
                         [--seq <n> [--data <json> | --data-file <path|->] [--stats <json>]]
                         Exchange one device's changes with the account, as a Host that keeps
                         Game Data on the device does. --stream names the installation; --base is
                         the revision of the last answer (default 0). With --seq, send batch n of
                         the stream: the newest Save and/or steps to add, e.g. --stats
                         '{"coins":3}'. A batch takes its number once (duplicate), a skipped
                         number is refused (sync_gap), parts the Manifest refuses are listed
                         under batch.refused, and the last Save the account accepts wins
  games stats show <gameId>
                         Print the signed-in Player's counters (Manifest data.stats) for the Game
  games stats add <gameId> <key> [--by <n>]
                         Add to a counter (default 1); prints its new value (stat_not_declared)
  admin takedown <gameId|reelId> --reason <text>
                         Admins only: take a Game (off the Feed, Share URL and game-host; files
                         quarantined) or a Reel (off the Feed; video private) down
  admin restore <gameId|reelId>
                         Admins only: undo a takedown
  admin purge <gameId> --reason <text>
                         Admins only, legal removal: delete a Game's files and videos for good
  admin ban <playerId> --reason <text>
                         Admins only: block the account (sessions and API keys) and take down
                         all its Games and Reels
  admin unban <playerId> Admins only: lift a ban and restore what the ban took down
  admin reports          Admins only: print open reports, oldest first (take the Reel or Game
                         down with admin takedown, or close the report with admin dismiss)
  admin dismiss <reportId>
                         Admins only: close a report without taking anything down
  admin comment-reports  Admins only: print open comment reports, oldest first (remove the
                         comment with comments remove, or close the report with admin
                         dismiss-comment)
  admin dismiss-comment <reportId>
                         Admins only: close a comment report and keep the comment
  admin collection-set <collectionId> --title <text> [--description <text>]
         [--position <n>] [--draft] --games <gameId,gameId,...>
                         Admins only: create or replace an editor collection (at most 24
                         Games, in order; lower --position comes first; --draft hides it)
  admin collection-remove <collectionId>
                         Admins only: delete an editor collection
                         Admin commands are idempotent and repeat until every file and video
                         has moved
  games launch <gameId>  Get a Launch Token and the Game URL to open (no sign-in needed)
  games share <gameId>   Print what the share page /g/<gameId> shows: title, Creator, Intro Reel
                         and dataUse (none, sdk or player) (no sign-in needed)
  games search [words] [--genre <genre>] [--sort popular|today|week|rising|new]
         [--games <gameId,gameId,...>] [--limit <n>] [--cursor <cursor>]
                         Print listed Games whose title, description or Creator name holds the
                         words, most played first; --sort today or week ranks by Qualified Plays
                         today (UTC) or in the last 7 days, rising by the gain over the week
                         before, new by publish time; --games keeps only those Games (at
                         most 30) (no sign-in needed)
  games bookmark <gameId>
                         Save a listed Game as the signed-in Player; prints bookmarked
  games unbookmark <gameId>
                         Take the Game off the saved list
  games bookmarks [gameId...] [--limit <n>] [--cursor <cursor>]
                         Print the signed-in Player's saved Games, newest first; with gameIds
                         (at most 30), only which of those are saved
  games following [--limit <n>] [--cursor <cursor>]
                         Print listed Games by the Creators the signed-in Player follows,
                         newest first
  feed [--limit <n>] [--cursor <cursor>] [--genre <genre>] [--game-id <id>] [--creator-id <id>]
                         Print one page of the Feed, ranked by Qualified Play rate, likes and
                         freshness with 20% exploration; each Reel has its likeCount. --genre
                         keeps only Games of that genre (no sign-in needed)
  collections            Print the published editor collections with their Games (no sign-in
                         needed)
  genres                 List every Genre a Game can declare with its count of listed Games
                         (no sign-in needed)
  reels download <reelId> video|poster --out <file>
                         Save a listed Reel's MP4 or poster JPEG (no sign-in needed)
  reels mine [--game-id <id>]
                         Print your Intro Reels and Play Reels, newest first, with starts, plays
                         and likes of each
  reels delete <reelId> --yes
                         Delete your Play Reel for good. Cannot be undone; the Game keeps the
                         plays it brought. Replace an Intro Reel first (games set-intro)
  reels publish <gameId> --video <file> [--poster <file>] [--intro]
                         Upload a Play Reel (your gameplay recording) for a published Game and
                         publish it into the Feed; same video and poster rules (and ffmpeg
                         conversion) as the Intro Reel. Prints reelId, gameId and shareUrl.
                         --intro also makes it the Intro Reel of your own Game
  reels like <reelId>    Like a Reel as the signed-in Player; prints liked and likeCount
  reels unlike <reelId>  Take the like back
  reels report <reelId> --reason spam|sexual|violent|hateful|illegal|other [--note <text>]
                         Report a Reel to the admins (signed-in Players and guests; once per Reel)
  comments list <gameId> [--cursor <cursor>]
                         Print a page of a Game's comments, newest first, with count and
                         nextCursor (no sign-in needed)
  comments received [--game-id <id>] [--cursor <cursor>]
                         Print the comments on your own Games, newest first, hidden Games too
  comments post <gameId> --body <text>
                         Comment on a Game (signed-in Players, not guests; 1-500 characters;
                         at most 30 in 24 hours)
  comments remove <commentId>
                         Remove a comment: yours, one on your Game, or any as an admin.
                         Cannot be undone
  comments report <commentId> --reason spam|sexual|violent|hateful|illegal|other [--note <text>]
                         Report a comment to the admins (signed-in Players and guests; once each)
  players block <playerId>
                         Block a Creator: Hosts hide their Reels for you
  players unblock <playerId>
                         Unblock a Creator
  players blocked        Print the Creators you blocked
  players follow <playerId>
                         Follow a Creator as the signed-in Player; prints following and
                         followerCount
  players unfollow <playerId>
                         Stop following a Creator
  players following [playerId...] [--limit <n>] [--cursor <cursor>]
                         Print the Creators the signed-in Player follows, newest first; with
                         playerIds (at most 30), only which of those are followed
  reels liked <reelId>...
                         Print which of these Reels (at most 30) the signed-in Player likes
  actions push (--data <json> | --data-file <path>)
                         Deliver up to 50 actions a Player took while offline, as a JSON array
                         of { id, kind, target, ... }: reel.like (reelId), game.bookmark
                         (gameId) and creator.follow (playerId) with want, the state the
                         Player wants; comment.post (gameId)
                         with body, posted once under that id; reel.report (reelId) with
                         reason; player.block (playerId) with want; play.record (playId) with
                         reel and want, whether the Play qualified. Prints one result per
                         action (applied or refused); sending the same batch again changes
                         nothing (- reads stdin)
  plays record --reel <reelId> [--play-id <uuid>] [--qualified]
                         Record a Play Session from a Reel as a Host does (no sign-in needed);
                         repeat with the printed playId and --qualified once it is a Qualified
                         Play (gameOver or 15 seconds)

Options:
  --api-url <url>        API base URL (or SAKUPLAY_API_URL)
  --api-key-stdin        Read an API key from stdin (or set SAKUPLAY_API_KEY_FILE)
  --version              Print the CLI version
  -h, --help             Show this help

Output is JSON on stdout. Refusals are JSON on stderr with a stable "code" (and "problems" when
several checks fail) and a non-zero exit.
`;

const usageExitCode = 2;

function usageRefusal(message = 'Unknown command. Run sakuplay --help.'): CliRefusal {
  return new CliRefusal('usage', message, usageExitCode);
}

function parse(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        'api-url': { type: 'string' },
        'api-key-stdin': { type: 'boolean', default: false },
        name: { type: 'string', default: 'cli' },
        video: { type: 'string' },
        poster: { type: 'string' },
        out: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        position: { type: 'string' },
        draft: { type: 'boolean', default: false },
        intro: { type: 'boolean', default: false },
        days: { type: 'string' },
        games: { type: 'string' },
        'game-id': { type: 'string' },
        reason: { type: 'string' },
        note: { type: 'string' },
        body: { type: 'string' },
        cursor: { type: 'string' },
        limit: { type: 'string' },
        genre: { type: 'string' },
        sort: { type: 'string' },
        'creator-id': { type: 'string' },
        by: { type: 'string' },
        stream: { type: 'string' },
        base: { type: 'string' },
        seq: { type: 'string' },
        stats: { type: 'string' },
        browser: { type: 'boolean', default: false },
        port: { type: 'string' },
        leaderboard: { type: 'string' },
        start: { type: 'string' },
        range: { type: 'string' },
        period: { type: 'string' },
        previous: { type: 'boolean', default: false },
        top: { type: 'string' },
        around: { type: 'string' },
        data: { type: 'string' },
        'data-file': { type: 'string' },
        'guest-token-file': { type: 'string' },
        reel: { type: 'string' },
        'play-id': { type: 'string' },
        qualified: { type: 'boolean', default: false },
        yes: { type: 'boolean', default: false },
        json: { type: 'boolean' },
        fetch: { type: 'boolean' },
        version: { type: 'boolean' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch {
    throw usageRefusal('Unknown or malformed option. Run sakuplay --help.');
  }
}

type Parsed = ReturnType<typeof parse>;

function gamesCommand(io: Io, options: GlobalOptions, { values, positionals }: Parsed) {
  const [, action, target, ...extra] = positionals;
  if (action === 'search') {
    return searchCatalog(io, options, {
      query: positionals.slice(2).join(' '),
      genre: values.genre,
      sort: values.sort,
      games: values.games,
      limit: values.limit,
      cursor: values.cursor,
    });
  }
  if (action === 'following' && target === undefined) {
    return listFollowingGames(io, options, { limit: values.limit, cursor: values.cursor });
  }
  if (action === 'bookmarks') {
    return listBookmarks(io, options, {
      targets: positionals.slice(2),
      limit: values.limit,
      cursor: values.cursor,
    });
  }
  if ((action === 'bookmark' || action === 'unbookmark') && target && extra.length === 0) {
    return bookmarkGame(io, options, target, action === 'bookmark');
  }
  if (action === 'insights' && extra.length === 0) {
    return showInsights(io, options, target, values.days);
  }
  if (action === 'set-intro') {
    const [reelId, ...more] = extra;
    if (!target || !reelId || more.length > 0) {
      throw usageRefusal('Run sakuplay games set-intro <gameId> <reelId>.');
    }
    return setIntroReel(io, options, target, reelId);
  }
  if (action === 'hide' || action === 'unhide' || action === 'delete') {
    if (!target || extra.length > 0) throw usageRefusal('Pass exactly one gameId.');
    return action === 'delete'
      ? deleteGame(io, options, target, values.yes)
      : hideGame(io, options, target, action === 'hide');
  }
  if (action === 'scores') {
    return scoresCommand(io, options, positionals.slice(2), {
      leaderboard: values.leaderboard,
      limit: values.limit,
      start: values.start,
      range: values.range,
      period: values.period,
      previous: values.previous,
    });
  }
  if (action === 'rounds') {
    return roundsCommand(io, options, positionals.slice(2), {
      leaderboard: values.leaderboard,
      top: values.top,
      around: values.around,
    });
  }
  if (action === 'player') return playerCommand(io, options, positionals.slice(2));
  if (action === 'stats') return statsCommand(io, options, positionals.slice(2), values.by);
  if (action === 'data') {
    return dataCommand(
      io,
      options,
      positionals.slice(2),
      { data: values.data, dataFile: values['data-file'] },
      { stream: values.stream, base: values.base, seq: values.seq, stats: values.stats },
    );
  }
  if (action === 'poster') {
    if (!target || extra.length !== 1 || !extra[0]) {
      throw usageRefusal('Run sakuplay games poster <gameId> <file>.');
    }
    return uploadPoster(io, options, target, extra[0]);
  }
  if (action === 'port') {
    const out = values.out ?? extra[0];
    if (!target || !out || extra.length > (values.out === undefined ? 1 : 0)) {
      throw usageRefusal('Run sakuplay games port <src> <out>.');
    }
    return portGame(io, {
      src: target,
      out,
      fetch: values.fetch ?? false,
      json: values.json ?? false,
    });
  }
  if (extra.length > 0) throw usageRefusal('Pass at most one Game directory.');
  if (action === 'list') {
    if (target) throw usageRefusal('Run sakuplay games list.');
    return listGames(io, options);
  }
  const gameId = values['game-id'];
  if (action === 'publish' && gameId !== undefined) {
    return publishGame(io, options, {
      resume: gameId,
      dir: target,
      video: values.video,
      poster: values.poster,
      title: values.title,
    });
  }
  if (!target) throw usageRefusal('Pass exactly one Game directory or gameId.');
  if (action === 'lint') return lintGame(target);
  if (action === 'preview') return previewGame(io, target, values.port, values.json ?? false);
  if (action === 'show') return showGame(io, options, target);
  if (action === 'launch') return launchGame(io, options, target);
  if (action === 'share') return shareGame(io, options, target);
  if (action !== 'publish') throw usageRefusal();
  if (!values.video) throw usageRefusal('Pass the Intro Reel with --video <file>.');
  return publishGame(io, options, {
    dir: target,
    video: values.video,
    poster: values.poster,
    title: values.title,
  });
}

function reelsCommand(io: Io, options: GlobalOptions, { values, positionals }: Parsed) {
  const [, action, reelId, file, ...extra] = positionals;
  if (action === 'mine' && reelId === undefined) {
    return listMyReels(io, options, values['game-id']);
  }
  if (action === 'delete') {
    if (!reelId || file !== undefined) throw usageRefusal('Pass exactly one Reel id.');
    return deleteReel(io, options, reelId, values.yes);
  }
  if (action === 'liked') return likedReels(io, options, positionals.slice(2));
  if (action === 'report') {
    if (!reelId || file !== undefined) throw usageRefusal('Pass exactly one Reel id.');
    return reportReel(io, options, reelId, { reason: values.reason, note: values.note });
  }
  if (action === 'publish') {
    if (!reelId || file !== undefined) throw usageRefusal('Pass exactly one gameId.');
    if (!values.video) throw usageRefusal('Pass the Play Reel with --video <file>.');
    return publishPlayReel(io, options, {
      gameId: reelId,
      video: values.video,
      poster: values.poster,
      intro: values.intro,
    });
  }
  if ((action === 'like' || action === 'unlike') && reelId && file === undefined) {
    return likeReel(io, options, reelId, action === 'like');
  }
  if (action !== 'download' || !reelId || extra.length > 0) throw usageRefusal();
  return downloadReelFile(io, options, { reelId, file, out: values.out });
}

function commentsCommand(io: Io, options: GlobalOptions, { values, positionals }: Parsed) {
  const [, action, target, ...extra] = positionals;
  if (action === 'received' && target === undefined) {
    return listReceivedComments(io, options, {
      gameId: values['game-id'],
      cursor: values.cursor,
    });
  }
  if (!target || extra.length > 0) throw usageRefusal('Pass exactly one id.');
  if (action === 'list') return listComments(io, options, target, values.cursor);
  if (action === 'post') return postComment(io, options, target, values.body);
  if (action === 'remove') return removeComment(io, options, target);
  if (action === 'report') {
    return reportComment(io, options, target, { reason: values.reason, note: values.note });
  }
  throw usageRefusal();
}

function playersCommand(io: Io, options: GlobalOptions, { values, positionals }: Parsed) {
  const [, action, target, ...extra] = positionals;
  if (action === 'following') {
    return listFollowing(io, options, {
      targets: positionals.slice(2),
      limit: values.limit,
      cursor: values.cursor,
    });
  }
  if (extra.length > 0) throw usageRefusal();
  if ((action === 'follow' || action === 'unfollow') && target) {
    return followCreator(io, options, target, action === 'follow');
  }
  if (action === 'blocked' && target === undefined) return listBlocks(io, options);
  if ((action === 'block' || action === 'unblock') && target) {
    return blockPlayer(io, options, target, action === 'block');
  }
  throw usageRefusal();
}

function adminCommand(io: Io, options: GlobalOptions, { values, positionals }: Parsed) {
  const [, action, target, ...extra] = positionals;
  if (action === 'reports' && target === undefined) return listReports(io, options);
  if (action === 'comment-reports' && target === undefined) {
    return listCommentReports(io, options);
  }
  if (action === 'dismiss-comment' && target && extra.length === 0) {
    return dismissCommentReport(io, options, target);
  }
  if (action === 'dismiss' && target && extra.length === 0) {
    return dismissReport(io, options, target);
  }
  if (!target || extra.length > 0) throw usageRefusal('Pass exactly one id.');
  if (action === 'collection-set') {
    return putCollection(io, options, target, {
      title: values.title,
      description: values.description,
      position: values.position,
      draft: values.draft,
      games: values.games,
    });
  }
  if (action === 'collection-remove') return deleteCollection(io, options, target);
  if (action === 'takedown') return takeDown(io, options, target, values.reason);
  if (action === 'restore') return restore(io, options, target);
  if (action === 'purge') return purge(io, options, target, values.reason);
  if (action === 'ban') return ban(io, options, target, values.reason);
  if (action === 'unban') return unban(io, options, target);
  throw usageRefusal();
}

async function dispatch(io: Io, argv: readonly string[]): Promise<unknown> {
  if (argv.some((arg) => secretPrefixes.some((prefix) => arg.includes(prefix)))) {
    throw new CliRefusal(
      'secret_in_argv',
      'API keys and guest tokens must not appear in arguments. Pipe the key to --api-key-stdin or set SAKUPLAY_API_KEY_FILE.',
      usageExitCode,
    );
  }
  const parsed = parse(argv);
  const { values, positionals } = parsed;
  const options: GlobalOptions = {
    apiUrl: values['api-url'],
    apiKeyStdin: values['api-key-stdin'],
  };
  const command = positionals.join(' ');
  if (values.version && command === '') return `${cliVersion}\n`;
  if (values.help || command === '' || command === 'help') return usage;
  const isPreview = positionals[0] === 'games' && positionals[1] === 'preview';
  const isPort = positionals[0] === 'games' && positionals[1] === 'port';
  if (values.json && command !== 'doctor' && !isPreview && !isPort) {
    throw usageRefusal('--json is only used with doctor, games preview and games port.');
  }
  if (values.fetch && !isPort) throw usageRefusal('--fetch is only used with games port.');
  if (command === 'doctor') return doctor(io, options);
  if (positionals[0] === 'games' && positionals[1] === 'sdk') {
    const [, , action, dir, ...extra] = positionals;
    if (action !== 'update' || !dir || extra.length) {
      throw usageRefusal('Run sakuplay games sdk update <dir>.');
    }
    return updateSdk(dir);
  }
  if (positionals[0] === 'games') return gamesCommand(io, options, parsed);
  if (positionals[0] === 'admin') return adminCommand(io, options, parsed);
  if (positionals[0] === 'reels') return reelsCommand(io, options, parsed);
  if (positionals[0] === 'players') return playersCommand(io, options, parsed);
  if (positionals[0] === 'comments') return commentsCommand(io, options, parsed);
  if (command === 'actions push') {
    return pushActions(io, options, { data: values.data, dataFile: values['data-file'] });
  }
  if (command === 'plays record') {
    return recordPlay(io, options, {
      reel: values.reel,
      playId: values['play-id'],
      qualified: values.qualified,
    });
  }
  if (command === 'feed') {
    return listFeed(io, options, {
      cursor: values.cursor,
      limit: values.limit,
      genre: values.genre,
      gameId: values['game-id'],
      creatorId: values['creator-id'],
    });
  }
  if (command === 'genres') return anonymous(io, options, (client) => client.listGenres());
  if (command === 'collections') {
    return anonymous(io, options, (client) => client.listCollections());
  }
  if (command === 'login') {
    return login(io, options, { browser: values.browser, port: values.port });
  }
  if (command === 'account delete') return deleteAccount(io, options, values.yes);
  if (command === 'logout') return logout(io);
  if (command === 'whoami') return whoami(io, options);
  if (command === 'api-keys create') return createApiKey(io, options, values.name);
  if (command === 'api-keys list') return listApiKeys(io, options);
  if (positionals[0] === 'api-keys' && positionals[1] === 'revoke') {
    const [, , apiKeyId, ...extra] = positionals;
    if (apiKeyId === undefined || extra.length > 0) {
      throw usageRefusal('Run sakuplay api-keys revoke <id>; api-keys list prints the ids.');
    }
    return revokeApiKey(io, options, apiKeyId);
  }
  if (command === 'guests create') return anonymous(io, options, (client) => client.createGuest());
  if (command === 'guests merge') return mergeGuest(io, options, values['guest-token-file']);
  if (command === 'profile clear-name') return setDisplayName(io, options, null);
  if (positionals[0] === 'profile' && positionals[1] === 'set-name') {
    const [, , name, ...extra] = positionals;
    if (name === undefined || extra.length > 0) {
      throw usageRefusal('Run sakuplay profile set-name <name>; quote a name with spaces.');
    }
    return setDisplayName(io, options, name);
  }
  if (command === 'profile clear-avatar') return clearAvatar(io, options);
  if (positionals[0] === 'profile' && positionals[1] === 'set-avatar') {
    const [, , path, ...extra] = positionals;
    if (path === undefined || extra.length > 0) {
      throw usageRefusal('Run sakuplay profile set-avatar <file.jpg>.');
    }
    return setAvatar(io, options, path);
  }
  if (command === 'profile clear-bio') return setBio(io, options, null);
  if (positionals[0] === 'profile' && positionals[1] === 'set-bio') {
    const [, , bio, ...extra] = positionals;
    if (bio === undefined || extra.length > 0) {
      throw usageRefusal('Run sakuplay profile set-bio <text>; quote a bio with spaces.');
    }
    return setBio(io, options, bio);
  }
  if (positionals[0] === 'creators' && positionals[1] === 'show') {
    const [, , playerId, ...extra] = positionals;
    if (playerId === undefined || extra.length > 0) {
      throw usageRefusal('Run sakuplay creators show <playerId>.');
    }
    return showCreator(io, options, playerId);
  }
  throw usageRefusal();
}

export async function run(argv: readonly string[], io: Io): Promise<number> {
  try {
    const result = await dispatch(io, argv);
    io.stdout(typeof result === 'string' ? result : `${JSON.stringify(result, null, 2)}\n`);
    return 0;
  } catch (error) {
    const refusal = toCliRefusal(error);
    io.stderr(`${JSON.stringify(refusal)}\n`);
    return refusal.exitCode;
  }
}
