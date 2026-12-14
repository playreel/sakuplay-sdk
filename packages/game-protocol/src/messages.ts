export const protocolVersion = 1;

export const leaderboardTopLimit = { default: 10, max: 100 } as const;

export const leaderboardStartLimit = 1_000_000;

export const roundWindow = {
  top: { default: 5, max: 25 },
  around: { default: 2, max: 10 },
} as const;

export const scoreLimit = 1e15;

export const statStepLimit = 1_000_000_000;

export function isValidScore(score: number): boolean {
  return Number.isFinite(score) && Math.abs(score) <= scoreLimit;
}

export interface LeaderboardDeclaration {
  key: string;
  order: 'asc' | 'desc';
  showcase?: boolean | undefined;
  min?: number | undefined;
  max?: number | undefined;
}

export interface GameDataShape {
  save?: { maxBytes: number; schema?: Record<string, unknown> | undefined } | undefined;
  leaderboards: readonly LeaderboardDeclaration[];
}

export type GameErrorCode =
  | 'not_signed_in'
  | 'sign_in_unavailable'
  | 'sign_in_cancelled'
  | 'not_found'
  | 'taken_down'
  | 'leaderboard_not_declared'
  | 'score_invalid'
  | 'save_not_declared'
  | 'save_too_large'
  | 'save_invalid'
  | 'stat_not_declared'
  | 'stat_invalid'
  | 'invalid_request'
  | 'account_banned'
  | 'rate_limited'
  | 'network_error'
  | 'host_error'
  | 'timeout'
  | 'no_host';

const gameErrorCodes: ReadonlySet<string> = new Set<GameErrorCode>([
  'not_signed_in',
  'sign_in_unavailable',
  'sign_in_cancelled',
  'not_found',
  'taken_down',
  'leaderboard_not_declared',
  'score_invalid',
  'save_not_declared',
  'save_too_large',
  'save_invalid',
  'stat_not_declared',
  'stat_invalid',
  'invalid_request',
  'account_banned',
  'rate_limited',
  'network_error',
  'host_error',
  'timeout',
  'no_host',
]);

export function isGameErrorCode(code: string): code is GameErrorCode {
  return gameErrorCodes.has(code);
}

export interface GameError {
  code: GameErrorCode;
  message: string;
}

export interface ScoreSubmitted {
  leaderboard: string;
  score: number;
  best: number;
  changed: boolean;
  rank: number;
  previousRank: number | null;
  players: number;
  percentile: number;
}

export interface LeaderboardEntry {
  rank: number;
  player: string;
  name: string;
  score: number;
  you: boolean;
}

export interface LeaderboardTop {
  leaderboard: string;
  order: 'asc' | 'desc';
  players: number;
  entries: LeaderboardEntry[];
}

export type LeaderboardRange = 'global' | 'around';

export interface PlayerInfo {
  id: string | null;
  name: string | null;
  signedIn: boolean;
  guest: boolean;
}

export interface RoundResult {
  status: 'ranked' | 'unranked' | 'offline';
  leaderboard: string | null;
  score: number;
  best: number | null;
  newBest: boolean;
  rank: number | null;
  previousRank: number | null;
  players: number | null;
  percentile: number | null;
  top: LeaderboardEntry[];
  around: LeaderboardEntry[];
  you: PlayerInfo;
}

export interface SaveLoaded {
  data: unknown;
}

export interface SaveStored {
  bytes: number;
  savedAt: string;
}

export interface StatsRead {
  stats: Record<string, number>;
}

export interface StatIncremented {
  key: string;
  value: number;
}

export interface MenuRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface HostLayout {
  menu: MenuRect;
}

export const menuCapsule = { width: 88, height: 32, inset: 8, clearance: 8 } as const;

export function capsuleRect(viewportWidth: number, safeTop: number): MenuRect {
  return {
    top: safeTop + menuCapsule.inset,
    left: viewportWidth - menuCapsule.inset - menuCapsule.width,
    width: menuCapsule.width,
    height: menuCapsule.height,
  };
}

export interface MethodParams {
  ready: Record<string, never>;
  layout: Record<string, never>;
  'score.submit': { score: number; leaderboard?: string };
  'leaderboard.top': { leaderboard: string; limit: number };
  'player.current': Record<string, never>;
  'player.signIn': Record<string, never>;
  'leaderboards.upload': { score: number; leaderboard?: string };
  'leaderboards.entries': {
    leaderboard: string;
    range: LeaderboardRange;
    start: number;
    count: number;
  };
  'round.end': { score: number; leaderboard?: string; top: number; around: number };
  'data.load': Record<string, never>;
  'data.save': { data: unknown };
  'stats.get': Record<string, never>;
  'stats.increment': { key: string; by: number };
}

export interface MethodResults {
  ready: Record<string, never>;
  layout: HostLayout;
  'score.submit': ScoreSubmitted;
  'leaderboard.top': LeaderboardTop;
  'player.current': PlayerInfo;
  'player.signIn': PlayerInfo;
  'leaderboards.upload': ScoreSubmitted;
  'leaderboards.entries': LeaderboardTop;
  'round.end': RoundResult;
  'data.load': SaveLoaded;
  'data.save': SaveStored;
  'stats.get': StatsRead;
  'stats.increment': StatIncremented;
}

export type Method = keyof MethodParams;

export type GameRequest = {
  [M in Method]: { sakuplay: 1; type: M; id: string; params: MethodParams[M] };
}[Method];

export interface GameOverNotice {
  sakuplay: 1;
  type: 'gameOver';
}

export interface LoadingProgressNotice {
  sakuplay: 1;
  type: 'loadingProgress';
  fraction: number;
}

export type GameMessage = GameRequest | GameOverNotice | LoadingProgressNotice;

export type HostResponse =
  | { sakuplay: 1; type: 'response'; id: string; ok: true; result: unknown }
  | { sakuplay: 1; type: 'response'; id: string; ok: false; error: GameError };

export interface PlayerChanged {
  sakuplay: 1;
  type: 'event';
  name: 'player.changed';
  player: PlayerInfo;
}

export type HostEvent = PlayerChanged;

export const signInTimeoutMs: number = 10 * 60_000;

export const maxRequestIdLength = 64;
