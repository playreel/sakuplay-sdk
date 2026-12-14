import { describe, expect, it } from 'vitest';
import { dataUse } from '../src/index.js';

describe('dataUse', () => {
  it('is none for a Game without the SDK', () => {
    expect(dataUse({ title: 'Static', genre: 'arcade', orientation: 'portrait' })).toBe('none');
    expect(dataUse(null)).toBe('none');
  });

  it('is sdk when the Game uses the SDK but declares no Player data', () => {
    expect(dataUse({ title: 'Plain', genre: 'arcade', orientation: 'portrait', sdk: 1 })).toBe(
      'sdk',
    );
    expect(dataUse({ sdk: 1, data: { stats: [], leaderboards: [] } })).toBe('sdk');
  });

  it('is player when the Manifest declares a Save, stats or leaderboards', () => {
    expect(dataUse({ sdk: 1, data: { save: { schema: {}, maxBytes: 100 } } })).toBe('player');
    expect(dataUse({ sdk: 1, data: { stats: [{ key: 'coins', kind: 'counter' }] } })).toBe(
      'player',
    );
    expect(dataUse({ sdk: 1, data: { leaderboards: [{ key: 'score', order: 'desc' }] } })).toBe(
      'player',
    );
  });
});
