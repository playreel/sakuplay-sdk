import { Validator } from '@cfworker/json-schema';
import type { GameDataShape, LeaderboardDeclaration } from '@sakuplay/game-protocol';
import { isValidScore, scoreLimit, statStepLimit } from '@sakuplay/game-protocol';
import type { Checked, CheckedSave, SchemaProblem } from './size.js';
import {
  checkSaveShape,
  checkSaveSize,
  depthOf,
  maxSaveDepth,
  noSaveDeclared,
  refused,
  saveJson,
} from './size.js';

export type { Checked, CheckedSave, DataRefusal, DataRefusalCode, SchemaProblem } from './size.js';
export { checkSaveSize, maxSaveDepth, noSaveDeclared, saveJson };
export type { LeaderboardDeclaration } from '@sakuplay/game-protocol';
export { isValidScore, scoreLimit, statStepLimit };

export interface SaveDeclaration {
  schema: Record<string, unknown>;
  maxBytes: number;
}

export interface StatDeclaration {
  key: string;
  kind: 'counter';
}

export interface DataDeclaration {
  save?: SaveDeclaration | undefined;
  stats?: readonly StatDeclaration[] | undefined;
  leaderboards?: readonly LeaderboardDeclaration[] | undefined;
}

export const schemaLimits = { bytes: 8 * 1024, depth: 16 } as const;

const subschemaMaps: ReadonlySet<string> = new Set([
  'properties',
  '$defs',
  'definitions',
  'dependentSchemas',
]);
const subschemaLists: ReadonlySet<string> = new Set(['allOf', 'anyOf', 'oneOf', 'prefixItems']);
const subschemas: ReadonlySet<string> = new Set([
  'items',
  'additionalItems',
  'additionalProperties',
  'unevaluatedItems',
  'unevaluatedProperties',
  'propertyNames',
  'contains',
  'not',
  'if',
  'then',
  'else',
]);
const refusedKeywords: Record<string, string> = {
  pattern: 'regular expressions (`pattern`) are not supported',
  patternProperties: 'regular expressions (`patternProperties`) are not supported',
  $id: '`$id` is not supported; use local `$ref` into `$defs`',
  $dynamicRef: '`$dynamicRef` is not supported',
  $dynamicAnchor: '`$dynamicAnchor` is not supported',
  $recursiveRef: '`$recursiveRef` is not supported',
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function schemaProblems(schema: unknown, path: string, depth: number): string[] {
  if (typeof schema === 'boolean') return [];
  if (!isObject(schema)) return [`${path} is not a schema`];
  if (depth > schemaLimits.depth)
    return [`${path} nests deeper than ${schemaLimits.depth} schemas`];
  const found: string[] = [];
  for (const [keyword, value] of Object.entries(schema)) {
    const reason = refusedKeywords[keyword];
    if (reason) found.push(`${path}/${keyword}: ${reason}`);
    if (keyword === '$ref' && (typeof value !== 'string' || !value.startsWith('#'))) {
      found.push(`${path}/$ref: only local references ("#/...") are allowed`);
    }
    if (subschemaMaps.has(keyword) && isObject(value)) {
      for (const [name, child] of Object.entries(value)) {
        found.push(...schemaProblems(child, `${path}/${keyword}/${name}`, depth + 1));
      }
    }
    if (subschemaLists.has(keyword) && Array.isArray(value)) {
      value.forEach((child, index) => {
        found.push(...schemaProblems(child, `${path}/${keyword}/${index}`, depth + 1));
      });
    }
    if (subschemas.has(keyword)) {
      found.push(...schemaProblems(value, `${path}/${keyword}`, depth + 1));
    }
  }
  return found;
}

export type Compiled = { ok: true } | { ok: false; problems: string[] };

export function compileDeclaration(declaration: DataDeclaration | undefined): Compiled {
  const schema = declaration?.save?.schema;
  if (schema === undefined) return { ok: true };
  const text = JSON.stringify(schema);
  if (text.length > schemaLimits.bytes) {
    return { ok: false, problems: [`data.save.schema is over ${schemaLimits.bytes} bytes`] };
  }
  const problems = schemaProblems(schema, '#', 1);
  if (problems.length > 0) return { ok: false, problems };
  try {
    new Validator(schema, '2020-12', false).validate(null);
  } catch (error) {
    return {
      ok: false,
      problems: [
        `data.save.schema does not compile: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }
  return { ok: true };
}

const validators = new Map<string, Validator>();
const validatorCacheSize = 64;
const reportedProblems = 10;
const wrapperKeywords: ReadonlySet<string> = new Set([
  'properties',
  'items',
  'prefixItems',
  'allOf',
  '$ref',
  'false',
]);

function validatorFor(schema: Record<string, unknown>): Validator {
  const key = JSON.stringify(schema);
  const cached = validators.get(key);
  if (cached) return cached;
  if (validators.size >= validatorCacheSize) validators.clear();
  const created = new Validator(schema, '2020-12', false);
  validators.set(key, created);
  return created;
}

function parsed(json: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(json) as unknown };
  } catch {
    return { ok: false };
  }
}

export function checkSaveData(
  shape: Pick<GameDataShape, 'save'>,
  data: unknown,
): Checked<CheckedSave> {
  const schema = shape.save?.schema;
  if (!shape.save || !schema) return checkSaveSize(shape, data);
  const json = saveJson(data);
  if (!json.ok) return json;
  return checkSave({ save: { schema, maxBytes: shape.save.maxBytes } }, json.value);
}

export function checkSave(
  declaration: DataDeclaration | undefined,
  json: string,
): Checked<CheckedSave> {
  const save = declaration?.save;
  if (!save) return refused('save_not_declared', noSaveDeclared);
  const sized = checkSaveShape({ save }, json);
  if (!sized.ok) return sized;
  const value = parsed(json);
  if (!value.ok) return refused('save_invalid', 'The Save must be JSON.');
  if (depthOf(value.value) > maxSaveDepth) {
    return refused('save_invalid', `The Save nests deeper than ${maxSaveDepth} levels.`);
  }
  const result = validatorFor(save.schema).validate(value.value);
  if (result.valid) return sized;
  const specific = result.errors.filter((error) => !wrapperKeywords.has(error.keyword));
  const problems: SchemaProblem[] = (specific.length > 0 ? specific : result.errors)
    .slice(0, reportedProblems)
    .map((error) => ({ code: 'save_invalid', message: error.error, path: error.instanceLocation }));
  return refused(
    'save_invalid',
    `The Save does not match the Manifest's data.save schema: ${problems.map((p) => `${p.path} ${p.message}`).join('; ')}`,
    problems,
  );
}

export function findLeaderboard(
  declaration: DataDeclaration | undefined,
  key: string | undefined,
): Checked<LeaderboardDeclaration> {
  const declared = declaration?.leaderboards ?? [];
  const found = key === undefined ? declared[0] : declared.find((board) => board.key === key);
  if (found) return { ok: true, value: found };
  const keys = declared.map((board) => board.key);
  return refused(
    'leaderboard_not_declared',
    key === undefined
      ? 'The Manifest declares no leaderboards.'
      : `The Manifest declares no leaderboard "${key}"${keys.length > 0 ? `; it declares ${keys.join(', ')}` : ''}.`,
  );
}

export function isBetterScore(order: 'asc' | 'desc', candidate: number, current: number): boolean {
  return order === 'desc' ? candidate > current : candidate < current;
}

export function checkScore(
  score: number,
  board: Pick<LeaderboardDeclaration, 'key' | 'min' | 'max'> = { key: '' },
): Checked<number> {
  if (!isValidScore(score)) {
    return refused(
      'score_invalid',
      `A score is a finite number between -${scoreLimit} and ${scoreLimit}.`,
    );
  }
  const { min = -scoreLimit, max = scoreLimit } = board;
  if (score < min || score > max) {
    return refused(
      'score_invalid',
      `The Manifest allows scores from ${min} to ${max} on the leaderboard "${board.key}".`,
    );
  }
  return { ok: true, value: score };
}

export function showcaseLeaderboard(
  declaration: DataDeclaration | undefined,
): LeaderboardDeclaration | undefined {
  return declaration?.leaderboards?.find((board) => board.showcase === true);
}

export function findStat(declaration: DataDeclaration | undefined, key: string): Checked<string> {
  const declared = declaration?.stats ?? [];
  if (declared.some((stat) => stat.key === key)) return { ok: true, value: key };
  const keys = declared.map((stat) => stat.key);
  return refused(
    'stat_not_declared',
    keys.length === 0
      ? 'The Manifest declares no data.stats.'
      : `The Manifest declares no stat "${key}"; it declares ${keys.join(', ')}.`,
  );
}

export function checkStatStep(by: number): Checked<number> {
  if (Number.isInteger(by) && by >= 1 && by <= statStepLimit) return { ok: true, value: by };
  return refused('stat_invalid', `A counter goes up by a whole number from 1 to ${statStepLimit}.`);
}

export function declaredStats(declaration: DataDeclaration | undefined): string[] {
  return (declaration?.stats ?? []).map((stat) => stat.key);
}
export type { BoardPeriod, LeaderboardPeriod, PeriodWindow } from './periods.js';
export {
  currentWindows,
  isLeaderboardPeriod,
  leaderboardPeriods,
  periodRetentionMs,
  periodWindow,
  periodZone,
  previousWindow,
} from './periods.js';
