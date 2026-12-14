export const takedownMarkerKey = (gameId: string) => `takedowns/${gameId}`;

export const publishedPrefix = (gameId: string) => `games/${gameId}/`;

export const quarantinePrefix = (gameId: string) => `quarantine/${gameId}/`;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return uuidPattern.test(value);
}
