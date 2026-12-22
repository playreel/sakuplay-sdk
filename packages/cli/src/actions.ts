import { readFile } from 'node:fs/promises';
import type { PlayerAction } from '@sakuplay/api-client';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

const usageExitCode = 2;
const actionBatchLimit = 50;

export interface ActionsInput {
  data: string | undefined;
  dataFile: string | undefined;
}

async function actionsText(io: Io, { data, dataFile }: ActionsInput): Promise<string> {
  if ((data === undefined) === (dataFile === undefined)) {
    throw new CliRefusal(
      'usage',
      'Pass the actions as --data <json> or --data-file <path> (- reads stdin).',
      usageExitCode,
    );
  }
  if (data !== undefined) return data;
  if (dataFile === '-') return io.readStdin();
  try {
    return await readFile(dataFile ?? '', 'utf8');
  } catch (error) {
    throw new CliRefusal(
      'data_file_unreadable',
      `Cannot read ${dataFile}: ${(error as Error).message}`,
    );
  }
}

function parseActions(text: string): PlayerAction[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CliRefusal('invalid_json', 'The actions are not valid JSON.', usageExitCode);
  }
  const actions =
    typeof parsed === 'object' && parsed !== null && 'actions' in parsed ? parsed.actions : parsed;
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > actionBatchLimit) {
    throw new CliRefusal(
      'usage',
      `Pass 1 to ${actionBatchLimit} actions as a JSON array of { id, kind, target } with want, body, reason or reel as the kind needs.`,
      usageExitCode,
    );
  }
  return actions as PlayerAction[];
}

export async function pushActions(io: Io, options: GlobalOptions, input: ActionsInput) {
  const actions = parseActions(await actionsText(io, input));
  return asPlayer(io, options, (client) => client.pushActions({ actions }));
}
