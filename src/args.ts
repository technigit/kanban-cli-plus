import { CliError, EXIT, dim, warn } from './output.js';

export type Args = { positional: string[]; flags: Record<string, string | boolean> };

const BOOLEAN_FLAGS = new Set([
  'json',
  'no-color',
  'help',
  'version',
  'all',
  'yes',
  'revoke',
  'remove',
  'local',
  'remote',
  'no-expiry',
  'title-only',
  'desc-only',
]);

/** Splits argv into positionals and flags; `--flag=value`, `--flag value` and bare booleans are supported. */
export function parseArgs(argv: string[]): Args {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (token === '-h') {
      flags.help = true;
      continue;
    }
    if (token === '-v') {
      flags.version = true;
      continue;
    }
    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }

    const body = token.slice(2);
    const eq = body.indexOf('=');
    if (eq !== -1) {
      flags[body.slice(0, eq)] = body.slice(eq + 1);
      continue;
    }
    if (BOOLEAN_FLAGS.has(body)) {
      flags[body] = true;
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || (next.startsWith('--') && next.length > 2)) {
      throw new CliError('usage', `Flag --${body} needs a value.`, EXIT.usage);
    }
    flags[body] = next;
    i++;
  }

  return { positional, flags };
}

export function stringFlag(args: Args, name: string): string | undefined {
  const value = args.flags[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new CliError('usage', `Flag --${name} needs a value.`, EXIT.usage);
  return value;
}

export function boolFlag(args: Args, name: string): boolean {
  return args.flags[name] === true;
}

export function intFlag(args: Args, name: string): number | undefined {
  const value = stringFlag(args, name);
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) throw new CliError('usage', `Flag --${name} needs an integer.`, EXIT.usage);
  return parsed;
}

export function requirePositional(args: Args, index: number, name: string): string {
  const value = args.positional[index];
  if (value === undefined || value === '') throw new CliError('usage', `Missing <${name}>.`, EXIT.usage);
  return value;
}

export function warnExtraPositionals(args: Args, maxIndex: number): void {
  const extra = args.positional.slice(maxIndex + 1).filter((value) => value !== '');
  if (extra.length > 0) warn(dim(`Ignoring extra input '${extra.join(' ')}'.`));
}
