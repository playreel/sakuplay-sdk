import type { GameDataShape } from '@sakuplay/game-protocol';

export type DataRefusalCode =
  | 'save_not_declared'
  | 'save_too_large'
  | 'save_invalid'
  | 'leaderboard_not_declared'
  | 'score_invalid'
  | 'stat_not_declared'
  | 'stat_invalid';

export interface SchemaProblem {
  code: 'save_invalid';
  message: string;
  path: string;
}

export interface DataRefusal {
  code: DataRefusalCode;
  message: string;
  problems?: SchemaProblem[];
}

export type Checked<T> = { ok: true; value: T } | { ok: false; refusal: DataRefusal };

export interface CheckedSave {
  json: string;
  bytes: number;
}

export const maxSaveDepth = 32;

const encoder = new TextEncoder();

export function refused<T>(
  code: DataRefusalCode,
  message: string,
  problems?: SchemaProblem[],
): Checked<T> {
  return { ok: false, refusal: { code, message, ...(problems ? { problems } : {}) } };
}

export const noSaveDeclared = 'The Manifest declares no data.save, so this Game has no Save.';

export function depthOf(value: unknown): number {
  let deepest = 0;
  const pending: [unknown, number][] = [[value, 1]];
  while (pending.length > 0) {
    const [current, depth] = pending.pop() as [unknown, number];
    if (typeof current !== 'object' || current === null) continue;
    deepest = Math.max(deepest, depth);
    if (deepest > maxSaveDepth) return deepest;
    for (const child of Object.values(current)) pending.push([child, depth + 1]);
  }
  return deepest;
}

function serialized(data: unknown): string | undefined {
  try {
    return JSON.stringify(data);
  } catch {
    return undefined;
  }
}

export function checkSaveShape(
  shape: Pick<GameDataShape, 'save'>,
  json: string,
): Checked<CheckedSave> {
  if (!shape.save) return refused('save_not_declared', noSaveDeclared);
  const bytes = encoder.encode(json).byteLength;
  if (bytes > shape.save.maxBytes) {
    return refused(
      'save_too_large',
      `The Save is ${bytes} bytes as JSON; the Manifest allows ${shape.save.maxBytes}.`,
    );
  }
  return { ok: true, value: { json, bytes } };
}

export function checkSaveSize(
  shape: Pick<GameDataShape, 'save'>,
  data: unknown,
): Checked<CheckedSave> {
  const json = serialized(data);
  if (json === undefined) return refused('save_invalid', 'The Save must be JSON.');
  return checkSaveShape(shape, json);
}

export function saveJson(data: unknown): Checked<string> {
  if (depthOf(data) > maxSaveDepth) {
    return refused('save_invalid', `The Save nests deeper than ${maxSaveDepth} levels.`);
  }
  const json = serialized(data);
  if (json === undefined) return refused('save_invalid', 'The Save must be JSON.');
  return { ok: true, value: json };
}
