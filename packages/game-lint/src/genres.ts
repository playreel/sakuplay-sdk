export const genres = [
  'arcade',
  'puzzle',
  'action',
  'casual',
  'idle',
  'strategy',
  'word',
  'board',
  'sports',
  'racing',
  'music',
  'simulation',
] as const;

export type Genre = (typeof genres)[number];

const known: ReadonlySet<string> = new Set(genres);

export function isGenre(value: string): value is Genre {
  return known.has(value);
}
