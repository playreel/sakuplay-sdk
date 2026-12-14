const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';

export const gameIdLength = 12;

export const gameIdPattern = /^[a-z2-7]{10,12}$/;

export function isGameId(value: string): boolean {
  return gameIdPattern.test(value);
}

export function newGameId(randomBytes: (length: number) => Uint8Array): string {
  return Array.from(randomBytes(gameIdLength), (byte) => alphabet[byte % alphabet.length]).join('');
}
