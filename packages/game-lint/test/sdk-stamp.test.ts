import { readFileSync } from 'node:fs';
import sdk from '@sakuplay/game-sdk/package.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { findStaleSdk } from '../src/index.js';

const sdkVersion = sdk.version;
const sdkBanner = `/*! @sakuplay/game-sdk v${sdkVersion} */`;

const unstamped =
  '(function(){function n(e){return e}Object.assign(globalThis,{sakuplay:n,SakuPlayError:n})})();';

function stamped(version: string) {
  return `/*! @sakuplay/game-sdk v${version} */\n${unstamped}`;
}

describe('findStaleSdk', () => {
  it('accepts the SDK script build this CLI ships', () => {
    const sample = new URL(
      '../../../games/examples/sdk-sample/game/generated/sakuplay-sdk.js',
      import.meta.url,
    );
    const text = readFileSync(sample, 'utf8');
    expect(text.startsWith(sdkBanner)).toBe(true);
    expect(findStaleSdk('generated/sakuplay-sdk.js', text)).toEqual([]);
    expect(findStaleSdk('vendor/sdk.js', stamped(sdkVersion))).toEqual([]);
    expect(findStaleSdk('generated/sakuplay-sdk.js', stamped('99.0.0'))).toEqual([]);
  });

  it('warns about a script build without a version stamp', () => {
    expect(findStaleSdk('generated/sakuplay-sdk.js', unstamped)).toEqual([
      expect.objectContaining({
        code: 'stale_sdk',
        path: 'generated/sakuplay-sdk.js',
        line: 1,
        message: expect.stringContaining(sdkVersion),
      }),
    ]);
    expect(findStaleSdk('js/vendor.js', `var a=1;${unstamped}`)).toEqual([
      expect.objectContaining({ code: 'stale_sdk', path: 'js/vendor.js' }),
    ]);
    expect(findStaleSdk('lib/sakuplay-sdk.js', 'window.sakuplay = {}')).toEqual([
      expect.objectContaining({ code: 'stale_sdk' }),
    ]);
  });

  it('warns about an older stamped build and names both versions', () => {
    const [found] = findStaleSdk('generated/sakuplay-sdk.js', stamped('0.0.9'));
    expect(found).toMatchObject({ code: 'stale_sdk' });
    expect(found?.message).toContain('0.0.9');
    expect(found?.message).toContain(sdkVersion);
  });

  it('ignores scripts that are not the SDK build', () => {
    expect(findStaleSdk('game.js', 'sakuplay.ready(); sakuplay.gameOver()')).toEqual([]);
    expect(findStaleSdk('generated/sakuplay-sdk.json', unstamped)).toEqual([]);
  });
});
