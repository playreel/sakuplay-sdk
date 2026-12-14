import { describe, expect, it } from 'vitest';
import type { DataDeclaration } from '../src/index.js';
import {
  checkSave,
  checkSaveSize,
  checkScore,
  checkStatStep,
  compileDeclaration,
  findLeaderboard,
  findStat,
  isBetterScore,
  maxSaveDepth,
  saveJson,
} from '../src/index.js';

const declaration: DataDeclaration = {
  save: {
    schema: {
      type: 'object',
      properties: { best: { type: 'integer', minimum: 0 }, rounds: { type: 'integer' } },
      required: ['best'],
      additionalProperties: false,
    },
    maxBytes: 64,
  },
  leaderboards: [
    { key: 'score', order: 'desc' },
    { key: 'time', order: 'asc' },
  ],
};

function nested(depth: number): unknown {
  let value: unknown = 0;
  for (let level = 0; level < depth; level += 1) value = [value];
  return value;
}

describe('checkSave', () => {
  it('accepts a Save that matches the schema and reports its JSON size', () => {
    expect(checkSave(declaration, '{"best":12,"rounds":3}')).toEqual({
      ok: true,
      value: { json: '{"best":12,"rounds":3}', bytes: 22 },
    });
  });

  it('refuses a Save over maxBytes before checking the schema', () => {
    const outcome = checkSave(declaration, JSON.stringify({ best: 1, padding: 'x'.repeat(64) }));
    expect(outcome).toMatchObject({ ok: false, refusal: { code: 'save_too_large' } });
  });

  it('refuses a schema mismatch and lists the specific problems', () => {
    const outcome = checkSave(declaration, '{"best":"high","extra":true}');
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.refusal.code).toBe('save_invalid');
    expect(outcome.refusal.problems).toEqual([
      { code: 'save_invalid', path: '#/best', message: expect.stringContaining('integer') },
      { code: 'save_invalid', path: '#', message: expect.stringContaining('extra') },
    ]);
  });

  it('refuses any Save when the Manifest declares none', () => {
    expect(checkSave({ leaderboards: [] }, '{"best":1}')).toMatchObject({
      ok: false,
      refusal: { code: 'save_not_declared' },
    });
    expect(checkSave(undefined, '{}')).toMatchObject({ refusal: { code: 'save_not_declared' } });
  });

  it('refuses text that is not JSON and nesting deeper than the limit', () => {
    const roomy: DataDeclaration = { save: { schema: {}, maxBytes: 65_536 } };
    expect(checkSave(roomy, '{')).toMatchObject({ refusal: { code: 'save_invalid' } });
    expect(checkSave(roomy, JSON.stringify(nested(maxSaveDepth + 1)))).toMatchObject({
      refusal: { code: 'save_invalid', message: expect.stringContaining('deeper') },
    });
  });
});

describe('saveJson and checkSaveSize', () => {
  it('serializes a Save and refuses deep nesting before serializing', () => {
    expect(saveJson({ best: 1 })).toEqual({ ok: true, value: '{"best":1}' });
    expect(saveJson(nested(100_000))).toMatchObject({
      ok: false,
      refusal: { code: 'save_invalid' },
    });
    expect(saveJson(undefined)).toMatchObject({ ok: false, refusal: { code: 'save_invalid' } });
  });

  it('checks only the declaration and maxBytes, not the schema', () => {
    expect(checkSaveSize({ save: { maxBytes: 16 } }, { anything: 1 })).toEqual({
      ok: true,
      value: { json: '{"anything":1}', bytes: 14 },
    });
    expect(checkSaveSize({ save: { maxBytes: 4 } }, { anything: 1 })).toMatchObject({
      refusal: { code: 'save_too_large' },
    });
    expect(checkSaveSize({}, {})).toMatchObject({ refusal: { code: 'save_not_declared' } });
  });
});

describe('compileDeclaration', () => {
  it('accepts the sample schema, local $ref and no Save at all', () => {
    expect(compileDeclaration(declaration)).toEqual({ ok: true });
    expect(
      compileDeclaration({
        save: {
          schema: {
            $defs: { count: { type: 'integer' } },
            type: 'object',
            properties: { pattern: { $ref: '#/$defs/count' } },
          },
          maxBytes: 64,
        },
      }),
    ).toEqual({ ok: true });
    expect(compileDeclaration({ leaderboards: [] })).toEqual({ ok: true });
  });

  it('refuses remote $ref, regular expressions and $id', () => {
    const outcome = compileDeclaration({
      save: {
        schema: {
          $id: 'https://example.com/s',
          type: 'object',
          properties: {
            name: { type: 'string', pattern: '^(a+)+$' },
            more: { $ref: 'https://example.com/other.json' },
          },
          patternProperties: { '^x': {} },
        },
        maxBytes: 64,
      },
    });
    expect(outcome).toEqual({
      ok: false,
      problems: [
        '#/$id: `$id` is not supported; use local `$ref` into `$defs`',
        '#/properties/name/pattern: regular expressions (`pattern`) are not supported',
        '#/properties/more/$ref: only local references ("#/...") are allowed',
        '#/patternProperties: regular expressions (`patternProperties`) are not supported',
      ],
    });
  });

  it('refuses an unresolvable local $ref, a huge schema and deep nesting', () => {
    expect(
      compileDeclaration({ save: { schema: { $ref: '#/$defs/missing' }, maxBytes: 8 } }),
    ).toMatchObject({ ok: false, problems: [expect.stringContaining('does not compile')] });
    expect(
      compileDeclaration({ save: { schema: { enum: ['x'.repeat(9000)] }, maxBytes: 8 } }),
    ).toMatchObject({ ok: false, problems: [expect.stringContaining('bytes')] });
    let deep: Record<string, unknown> = { type: 'integer' };
    for (let level = 0; level < 20; level += 1) deep = { items: deep };
    expect(compileDeclaration({ save: { schema: deep, maxBytes: 8 } })).toMatchObject({
      ok: false,
      problems: [expect.stringContaining('deeper')],
    });
  });
});

describe('findLeaderboard', () => {
  it('finds a declared key, or the first one when none is given', () => {
    expect(findLeaderboard(declaration, 'time')).toEqual({
      ok: true,
      value: { key: 'time', order: 'asc' },
    });
    expect(findLeaderboard(declaration, undefined)).toEqual({
      ok: true,
      value: { key: 'score', order: 'desc' },
    });
  });

  it('refuses an undeclared key with the declared ones in the message', () => {
    expect(findLeaderboard(declaration, 'coins')).toEqual({
      ok: false,
      refusal: {
        code: 'leaderboard_not_declared',
        message: 'The Manifest declares no leaderboard "coins"; it declares score, time.',
      },
    });
    expect(findLeaderboard({}, undefined)).toMatchObject({
      refusal: { code: 'leaderboard_not_declared' },
    });
  });
});

describe('scores', () => {
  it('compares by the leaderboard order', () => {
    expect(isBetterScore('desc', 5, 3)).toBe(true);
    expect(isBetterScore('asc', 5, 3)).toBe(false);
    expect(isBetterScore('desc', 3, 3)).toBe(false);
  });

  it('accepts finite scores within the limit', () => {
    expect(checkScore(1280)).toEqual({ ok: true, value: 1280 });
    expect(checkScore(-2.5).ok).toBe(true);
    expect(checkScore(Number.POSITIVE_INFINITY)).toMatchObject({
      refusal: { code: 'score_invalid' },
    });
    expect(checkScore(2e15)).toMatchObject({ refusal: { code: 'score_invalid' } });
  });
});

describe('stats', () => {
  const counters: DataDeclaration = {
    stats: [
      { key: 'coins', kind: 'counter' },
      { key: 'jumps', kind: 'counter' },
    ],
  };

  it('finds a declared counter and refuses others with the declared keys', () => {
    expect(findStat(counters, 'coins')).toEqual({ ok: true, value: 'coins' });
    expect(findStat(counters, 'gems')).toEqual({
      ok: false,
      refusal: {
        code: 'stat_not_declared',
        message: 'The Manifest declares no stat "gems"; it declares coins, jumps.',
      },
    });
    expect(findStat({}, 'coins')).toMatchObject({
      ok: false,
      refusal: { code: 'stat_not_declared' },
    });
  });

  it('accepts whole steps from 1 up to the limit', () => {
    expect(checkStatStep(1)).toEqual({ ok: true, value: 1 });
    expect(checkStatStep(1_000_000_000)).toEqual({ ok: true, value: 1_000_000_000 });
    for (const by of [0, -1, 1.5, 1_000_000_001, Number.NaN]) {
      expect(checkStatStep(by)).toMatchObject({ ok: false, refusal: { code: 'stat_invalid' } });
    }
  });
});
