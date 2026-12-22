import type { Client, GameLaunch } from '@sakuplay/api-client';
import type { HostLayout } from '@sakuplay/game-protocol';
import { refusalOf } from '@sakuplay/api-client';
import type {
  DescribedError,
  DeviceSaves,
  GameBridge,
  GameDataApi,
  LocalGameData,
} from './index.js';
import { createGameBridge } from './index.js';

export function describeApiError(error: unknown): DescribedError {
  const refusal = refusalOf(error);
  if (refusal) return { code: refusal.code, message: refusal.message };
  if (error instanceof TypeError)
    return { code: 'network_error', message: 'SakuPlay is offline; try again.' };
  return { code: 'host_error', message: error instanceof Error ? error.message : String(error) };
}

export function clientGameDataApi(client: Client): GameDataApi {
  return {
    submitScore: (request) => client.submitScore(request),
    getLeaderboard: (request) => client.getLeaderboard(request),
    getGamePlayer: (request) => client.getGamePlayer(request),
    endRound: (request) => client.endRound(request),
    loadSave: (request) => client.loadSave(request),
    writeSave: (request) => client.writeSave(request),
    getStats: (request) => client.getStats(request),
    incrementStat: (request) => client.incrementStat(request),
  };
}

export interface HostBridgeDeps {
  client: Client;
  device: DeviceSaves;
  local?(): LocalGameData | undefined | Promise<LocalGameData | undefined>;
  signedIn(): boolean;
  becomeGuest?(): Promise<unknown>;
  signIn?(): Promise<boolean>;
  ready?(): void;
  loadingProgress?(fraction: number): void;
  gameOver(): void;
  layout(): HostLayout;
  now(): Date;
}

export function hostBridge(launch: GameLaunch, deps: HostBridgeDeps): GameBridge {
  return createGameBridge({
    gameId: launch.gameId,
    data: launch.data,
    signedIn: deps.signedIn,
    ...(deps.becomeGuest ? { becomeGuest: deps.becomeGuest } : {}),
    ...(deps.signIn ? { signIn: deps.signIn } : {}),
    api: clientGameDataApi(deps.client),
    device: deps.device,
    ...(deps.local ? { local: deps.local } : {}),
    now: deps.now,
    describeError: describeApiError,
    ready: () => deps.ready?.(),
    loadingProgress: (fraction) => deps.loadingProgress?.(fraction),
    gameOver: deps.gameOver,
    layout: deps.layout,
  });
}
