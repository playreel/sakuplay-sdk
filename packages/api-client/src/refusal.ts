import { ApiError } from './generated/index.js';
import type { Problem } from './generated/index.js';

export interface Refusal {
  status: number;
  code: string;
  message: string;
  problems?: Problem[];
  resetAt?: string;
  limit?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function refusalOf(error: unknown): Refusal | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const { details } = error;
  const code = isRecord(details) && typeof details.code === 'string' ? details.code : 'api_error';
  const refusal: Refusal = { status: error.status, code, message: error.message };
  if (isRecord(details) && Array.isArray(details.problems)) {
    refusal.problems = details.problems as Problem[];
  }
  if (isRecord(details) && typeof details.resetAt === 'string') {
    refusal.resetAt = details.resetAt;
  }
  if (isRecord(details) && typeof details.limit === 'string') {
    refusal.limit = details.limit;
  }
  return refusal;
}
