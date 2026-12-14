import { createSakuPlay, type SakuPlay } from './client.js';

export type {
  GameErrorCode,
  HostLayout,
  LeaderboardEntry,
  LeaderboardRange,
  LeaderboardTop,
  MenuRect,
  PlayerInfo,
  RoundResult,
  SaveStored,
  ScoreSubmitted,
  StatIncremented,
} from '@sakuplay/game-protocol';
export type { EntriesOptions, RoundEnd, SakuPlay, SakuPlayOptions } from './client.js';
export { menuCapsule } from '@sakuplay/game-protocol';
export { createSakuPlay, defaultTimeoutMs, layoutProperties, SakuPlayError } from './client.js';
export type { HostWindow, StyledDocument, Transport } from './transport.js';
export { detectTransport } from './transport.js';

export const sakuplay: SakuPlay = createSakuPlay();
