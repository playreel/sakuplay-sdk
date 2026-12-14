export const dataUses = ['none', 'sdk', 'player'] as const;

export type DataUse = (typeof dataUses)[number];

interface StoredManifest {
  sdk?: unknown;
  data?: {
    save?: unknown;
    stats?: readonly unknown[];
    leaderboards?: readonly unknown[];
  };
}

function declaresPlayerData(data: StoredManifest['data']): boolean {
  if (!data) return false;
  return (
    data.save !== undefined || (data.stats?.length ?? 0) > 0 || (data.leaderboards?.length ?? 0) > 0
  );
}

export function dataUse(manifest: unknown): DataUse {
  if (typeof manifest !== 'object' || manifest === null) return 'none';
  const stored = manifest as StoredManifest;
  if (stored.sdk === undefined) return 'none';
  return declaresPlayerData(stored.data) ? 'player' : 'sdk';
}
