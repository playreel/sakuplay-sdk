import type { AcceptedPackage, AcceptedPoster, AcceptedVideo } from '@sakuplay/api-client';
import type { Bearer } from './api.js';
import type { Io } from './io.js';
import type { CliProblem } from './refusal.js';
import { CliRefusal } from './refusal.js';

interface Upload {
  path: string;
  contentType: string;
  failure: string;
}

const uploads = {
  package: { path: 'package', contentType: 'application/zip', failure: 'package_upload_failed' },
  video: { path: 'video', contentType: 'video/mp4', failure: 'video_upload_failed' },
  poster: { path: 'poster', contentType: 'image/jpeg', failure: 'poster_upload_failed' },
} as const satisfies Record<string, Upload>;

interface Accepted {
  package: AcceptedPackage;
  video: AcceptedVideo;
  poster: AcceptedPoster;
}

interface RefusalBody {
  code?: unknown;
  message?: unknown;
  problems?: unknown;
}

export async function refusalFromResponse(
  response: Response,
  fallback: string,
): Promise<CliRefusal> {
  const body = (await response.json().catch(() => ({}))) as RefusalBody;
  const code = typeof body.code === 'string' ? body.code : fallback;
  const message =
    typeof body.message === 'string'
      ? body.message
      : `The request failed with HTTP ${response.status}.`;
  const problems = Array.isArray(body.problems) ? (body.problems as CliProblem[]) : undefined;
  return new CliRefusal(code, message, 1, problems);
}

export function putFile<K extends keyof Accepted>(
  io: Io,
  { apiUrl, token }: Bearer,
  gameId: string,
  kind: K,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Accepted[K]> {
  const url = `${apiUrl.replace(/\/+$/, '')}/games/${gameId}/${uploads[kind].path}`;
  return putTo(io, token, url, kind, bytes);
}

export async function putTo<K extends keyof Accepted>(
  io: Io,
  token: string,
  url: string,
  kind: K,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Accepted[K]> {
  const upload: Upload = uploads[kind];
  let response: Response;
  try {
    response = await io.fetch(url, {
      method: 'PUT',
      headers: { 'content-type': upload.contentType, authorization: `Bearer ${token}` },
      body: bytes,
    });
  } catch (error) {
    throw new CliRefusal(upload.failure, `The upload failed: ${(error as Error).message}`);
  }
  if (!response.ok) throw await refusalFromResponse(response, upload.failure);
  return (await response.json()) as Accepted[K];
}
