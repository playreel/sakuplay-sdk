import { refusalOf } from '@sakuplay/api-client';

export interface CliProblem {
  code: string;
  message: string;
  path?: string;
  line?: number;
}

export interface CliRefusalJson {
  code: string;
  message: string;
  gameId?: string;
  problems?: readonly CliProblem[];
  warnings?: readonly CliProblem[];
  resetAt?: string;
  limit?: string;
}

export interface RateLimit {
  resetAt?: string | undefined;
  limit?: string | undefined;
}

export class CliRefusal extends Error {
  readonly code: string;
  readonly exitCode: number;
  readonly problems: readonly CliProblem[] | undefined;
  readonly gameId: string | undefined;
  readonly rateLimit: RateLimit;
  readonly warnings: readonly CliProblem[];

  constructor(
    code: string,
    message: string,
    exitCode = 1,
    problems?: readonly CliProblem[],
    gameId?: string,
    rateLimit: RateLimit = {},
    warnings: readonly CliProblem[] = [],
  ) {
    super(message);
    this.name = 'CliRefusal';
    this.code = code;
    this.exitCode = exitCode;
    this.problems = problems;
    this.gameId = gameId;
    this.rateLimit = rateLimit;
    this.warnings = warnings;
  }

  static fromProblems(
    problems: readonly CliProblem[],
    warnings: readonly CliProblem[] = [],
  ): CliRefusal {
    return new CliRefusal(
      problems[0]?.code ?? 'checks_failed',
      problems.map((found) => found.message).join(' '),
      1,
      problems,
      undefined,
      {},
      warnings,
    );
  }

  withGameId(gameId: string): CliRefusal {
    return new CliRefusal(
      this.code,
      this.message,
      this.exitCode,
      this.problems,
      gameId,
      this.rateLimit,
      this.warnings,
    );
  }

  toJSON(): CliRefusalJson {
    return {
      code: this.code,
      message: this.message,
      ...(this.gameId ? { gameId: this.gameId } : {}),
      ...(this.problems ? { problems: this.problems } : {}),
      ...(this.warnings.length > 0 ? { warnings: this.warnings } : {}),
      ...(this.rateLimit.resetAt ? { resetAt: this.rateLimit.resetAt } : {}),
      ...(this.rateLimit.limit ? { limit: this.rateLimit.limit } : {}),
    };
  }
}

export function toCliRefusal(error: unknown): CliRefusal {
  if (error instanceof CliRefusal) return error;
  const api = refusalOf(error);
  if (api) {
    return new CliRefusal(api.code, api.message, 1, api.problems, undefined, {
      resetAt: api.resetAt,
      limit: api.limit,
    });
  }
  if (error instanceof TypeError && error.message.includes('fetch')) {
    return new CliRefusal('network_error', error.message);
  }
  return new CliRefusal('unexpected_error', error instanceof Error ? error.message : String(error));
}

export function refusalCode(error: unknown): string | undefined {
  if (error instanceof CliRefusal) return error.code;
  return refusalOf(error)?.code;
}
