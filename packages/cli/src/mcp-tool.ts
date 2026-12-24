export type Field = {
  type: 'string' | 'integer' | 'boolean' | 'json';
  description: string;
  optional?: true;
};

export type Effect = 'read' | 'write' | 'overwrite' | 'delete';

export interface Tool {
  name: string;
  description: string;
  effect: Effect;
  fields: Record<string, Field>;
  argv?(args: Record<string, unknown>): string[];
}

export const text = (description: string): Field => ({ type: 'string', description });
export const maybe = (field: Field): Field => ({ ...field, optional: true });
export const whole = (description: string): Field => ({ type: 'integer', description });
export const yesNo = (description: string): Field => ({ type: 'boolean', description });

export const gameId = text('The Game id, e.g. k3v7q2mxabpd.');

export function flags(args: Record<string, unknown>, names: readonly string[]): string[] {
  return names.flatMap((name) =>
    args[name] === undefined ? [] : [`--${name}=${String(args[name])}`],
  );
}

export const s = (value: unknown) => String(value);

export const annotationsOf = (effect: Effect) => ({
  readOnlyHint: effect === 'read',
  destructiveHint: effect === 'overwrite' || effect === 'delete',
});
