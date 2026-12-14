import manifest from '../package.json' with { type: 'json' };

export const sdkVersion: string = manifest.version;

export const sdkBanner: string = `/*! @sakuplay/game-sdk v${sdkVersion} */`;
