import { compileDeclaration, scoreLimit } from '@sakuplay/game-data';
import { z } from 'zod';
import { genres } from './genres.js';
import { isPreloadPattern } from './preload.js';
import type { Problem } from './problem.js';
import { problem } from './problem.js';

export const manifestPath = 'sakuplay.json';

const genreError = `genre must be one of: ${genres.join(', ')}`;

const dataKey = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/, 'keys are 1-32 lowercase letters, digits or _');

function uniqueKeys(entries: readonly { key: string }[]): boolean {
  return new Set(entries.map((entry) => entry.key)).size === entries.length;
}

const ManifestData = z
  .object({
    save: z
      .object({
        schema: z.record(z.string(), z.unknown()),
        maxBytes: z.number().int().positive().max(65_536).default(65_536),
      })
      .strict()
      .optional(),
    stats: z
      .array(z.object({ key: dataKey, kind: z.literal('counter') }).strict())
      .max(32)
      .refine(uniqueKeys, 'stat keys must be unique')
      .optional(),
    leaderboards: z
      .array(
        z
          .object({
            key: dataKey,
            order: z.enum(['asc', 'desc']),
            showcase: z.boolean().optional(),
            min: z.number().min(-scoreLimit).max(scoreLimit).optional(),
            max: z.number().min(-scoreLimit).max(scoreLimit).optional(),
          })
          .strict()
          .refine(
            (board) => board.min === undefined || board.max === undefined || board.min <= board.max,
            'leaderboard min must not be above max',
          ),
      )
      .max(8)
      .refine(uniqueKeys, 'leaderboard keys must be unique')
      .refine(
        (boards) => boards.filter((board) => board.showcase).length <= 1,
        'at most one leaderboard can be the showcase',
      )
      .optional(),
  })
  .strict();

export const creditRoles = ['lead', 'improve', 'fix', 'art', 'sound', 'idea'] as const;

const ManifestSchema = z
  .object({
    $schema: z.string().optional(),
    title: z.string().trim().min(1).max(80),
    genre: z
      .string({ error: genreError })
      .trim()
      .toLowerCase()
      .pipe(z.enum(genres, { error: genreError })),
    description: z.string().trim().min(1).max(300).optional(),
    howToPlay: z.string().trim().min(1).max(500).optional(),
    credits: z
      .array(
        z
          .object({
            by: z.string().trim().min(1).max(40),
            role: z.enum(creditRoles),
            what: z.string().trim().min(1).max(120).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(8)
      .optional(),
    tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
    orientation: z.literal('portrait'),
    sdk: z.literal(1).optional(),
    preload: z.array(z.string().max(512).refine(isPreloadPattern)).max(300).optional(),
    data: ManifestData.optional(),
  })
  .strict()
  .refine((manifest) => manifest.data === undefined || manifest.sdk !== undefined, {
    message: 'data needs "sdk": 1, because only the SDK reads or writes Game Data',
    path: ['data'],
  });

export type Manifest = z.infer<typeof ManifestSchema>;

export type ManifestResult = { ok: true; manifest: Manifest } | { ok: false; problems: Problem[] };

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

export function parseManifest(text: string): ManifestResult {
  const json = parseJson(text);
  if (!json.ok) {
    return {
      ok: false,
      problems: [
        problem('manifest_invalid', `${manifestPath} is not valid JSON.`, { path: manifestPath }),
      ],
    };
  }
  const parsed = ManifestSchema.safeParse(json.value);
  if (parsed.success) {
    const compiled = compileDeclaration(parsed.data.data);
    if (compiled.ok) return { ok: true, manifest: parsed.data };
    return {
      ok: false,
      problems: [
        problem(
          'manifest_invalid',
          `${manifestPath} data.save.schema is not supported: ${compiled.problems.join('; ')}.`,
          { path: manifestPath },
        ),
      ],
    };
  }
  const orientation = parsed.error.issues.filter((issue) => issue.path[0] === 'orientation');
  const others = parsed.error.issues.filter((issue) => issue.path[0] !== 'orientation');
  const problems: Problem[] = [];
  if (orientation.length > 0) {
    problems.push(
      problem('manifest_not_portrait', `${manifestPath} must declare "orientation": "portrait".`, {
        path: manifestPath,
      }),
    );
  }
  if (others.length > 0) {
    problems.push(
      problem(
        'manifest_invalid',
        `${manifestPath} is invalid: ${z.prettifyError(new z.ZodError(others)).replace(/\n/g, ' ')}`,
        { path: manifestPath },
      ),
    );
  }
  return { ok: false, problems };
}
