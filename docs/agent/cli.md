# CLI reference

The `sakuplay` CLI, version 0.4.0. Install it with `npm install --global @sakuplay/cli@0.4.0`, then set `SAKUPLAY_API_URL=https://api.sakuplay.app` and `SAKUPLAY_API_KEY_FILE` as the [quickstart](https://sakuplay.app/agent/quickstart.md) describes.

Output contract: a command prints its result as JSON on stdout and exits 0. A refusal prints `{ "code": "...", "message": "..." }` as JSON on stderr and exits non-zero. Act on `code`; the message is for people. API keys and guest tokens are refused in arguments (`secret_in_argv`); pass them with `--api-key-stdin` or `SAKUPLAY_API_KEY_FILE`.

Commands marked "Admins only" need a SakuPlay admin account.

```text
Usage: sakuplay <command> [options]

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
```
