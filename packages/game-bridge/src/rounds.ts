import type {
  GameDataShape,
  LeaderboardTop,
  MethodParams,
  PlayerInfo,
  RoundResult,
} from '@sakuplay/game-protocol';

export const signedOutPlayer: PlayerInfo = { id: null, name: null, signedIn: false, guest: false };

export interface RoundApi {
  endRound(request: {
    gameId: string;
    score: number;
    leaderboard?: string;
    top: number;
    around: number;
  }): Promise<RoundResult>;
  getLeaderboard(request: {
    gameId: string;
    leaderboard: string;
    limit: number;
  }): Promise<LeaderboardTop>;
}

export interface RoundContext {
  gameId: string;
  data: GameDataShape;
  signedIn: boolean;
  api: RoundApi;
  offline(error: unknown): boolean;
  undeclared(leaderboard: string | undefined): Error;
}

function unscored(
  status: 'unranked' | 'offline',
  leaderboard: string | null,
  score: number,
  you: PlayerInfo,
): RoundResult {
  return {
    status,
    leaderboard,
    score,
    best: null,
    newBest: false,
    rank: null,
    previousRank: null,
    players: null,
    percentile: null,
    top: [],
    around: [],
    you,
  };
}

function declaredKey(data: GameDataShape, leaderboard: string | undefined): string | undefined {
  if (leaderboard === undefined) return data.leaderboards[0]?.key;
  return data.leaderboards.some((board) => board.key === leaderboard) ? leaderboard : undefined;
}

async function unrankedRound(
  context: RoundContext,
  key: string,
  { score, top }: MethodParams['round.end'],
): Promise<RoundResult> {
  const result = unscored('unranked', key, score, signedOutPlayer);
  if (top === 0) return result;
  const board = await context.api.getLeaderboard({
    gameId: context.gameId,
    leaderboard: key,
    limit: top,
  });
  return { ...result, players: board.players, top: board.entries };
}

export async function endRound(
  context: RoundContext,
  params: MethodParams['round.end'],
): Promise<RoundResult> {
  const key = declaredKey(context.data, params.leaderboard);
  if (key === undefined) throw context.undeclared(params.leaderboard);
  try {
    if (!context.signedIn) return await unrankedRound(context, key, params);
    return await context.api.endRound({ gameId: context.gameId, ...params, leaderboard: key });
  } catch (error) {
    if (!context.offline(error)) throw error;
    const you = context.signedIn ? { ...signedOutPlayer, signedIn: true } : signedOutPlayer;
    return unscored('offline', key, params.score, you);
  }
}
