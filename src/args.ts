import { CliError, EXIT, dim, warn } from './output.js';

export type Args = { positional: string[]; flags: Record<string, string | boolean | string[]> };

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

const LIST_FLAGS = new Set(['column', 'columns', 'except', 'exclude']);
const VALUE_FLAGS = new Set([
  'board',
  'alias',
  'password',
  'days',
  'match',
  'color',
  'desc',
  'due',
  'position',
  'title',
  'set',
  ...LIST_FLAGS,
]);

function pushFlag(flags: Record<string, string | boolean | string[]>, name: string, value: string): void {
  if (!LIST_FLAGS.has(name)) {
    flags[name] = value;
    return;
  }
  const existing = flags[name];
  if (existing === undefined) flags[name] = [value];
  else if (Array.isArray(existing)) existing.push(value);
  else flags[name] = [String(existing), value];
}

/** Splits argv into positionals and flags; `--flag=value`, `--flag value` and bare booleans are supported. */
export function parseArgs(argv: string[]): Args {
  const positional: string[] = [];
  const flags: Record<string, string | boolean | string[]> = {};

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
      const name = body.slice(0, eq);
      if (!BOOLEAN_FLAGS.has(name) && !VALUE_FLAGS.has(name)) {
        throw new CliError('usage', `Unknown flag --${name}.`, EXIT.usage);
      }
      pushFlag(flags, name, body.slice(eq + 1));
      continue;
    }
    if (BOOLEAN_FLAGS.has(body)) {
      flags[body] = true;
      continue;
    }
    if (!VALUE_FLAGS.has(body)) {
      throw new CliError('usage', `Unknown flag --${body}.`, EXIT.usage);
    }
    const next = argv[i + 1];
    if (next === undefined || (next.startsWith('--') && next.length > 2)) {
      throw new CliError('usage', `Flag --${body} needs a value.`, EXIT.usage);
    }
    pushFlag(flags, body, next);
    i++;
  }

  return { positional, flags };
}

export function stringFlag(args: Args, name: string): string | undefined {
  const value = args.flags[name];
  if (value === undefined) return undefined;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[value.length - 1];
  throw new CliError('usage', `Flag --${name} needs a value.`, EXIT.usage);
}

export function stringListFlag(args: Args, name: string): string[] {
  const value = args.flags[name];
  if (value === undefined) return [];
  const parts = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return parts
    .flatMap((part) => part.split(','))
    .map((part) => part.trim())
    .filter(Boolean);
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
