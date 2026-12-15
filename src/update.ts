import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from './config.js';
import { dim, isJsonMode, warn } from './output.js';
import type { Backend } from './store/types.js';

const ENDPOINT = 'https://kanbanthing.com/api/cli/version';
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

type Release = { latest?: string; minimum?: string; message?: string | null };
type Cache = Release & { checkedAt: number };

/** Returns -1, 0 or 1 comparing dotted numeric versions. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] ?? 0;
    const y = right[i] ?? 0;
    if (Number.isNaN(x) || Number.isNaN(y)) return 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** Prints an update notice to stderr at most once per day; never throws and never blocks the command. */
export async function notifyIfOutdated(current: string, backend: Backend = 'remote'): Promise<void> {
  const envLocal = process.env.KANBAN_BACKEND?.trim().toLowerCase() === 'local';
  if (backend === 'local' || envLocal || isJsonMode() || !process.stdout.isTTY || process.env.KANBAN_NO_UPDATE_CHECK === '1') return;
  try {
    const release = await loadRelease(current);
    if (!release) return;

    if (release.minimum && compareVersions(current, release.minimum) < 0) {
      warn(`kanban ${current} is no longer supported (minimum ${release.minimum}). Update: npm i -g kanbanthing`);
    } else if (release.latest && compareVersions(current, release.latest) < 0) {
      warn(dim(`A new version of kanban is available (${release.latest}). Update: npm i -g kanbanthing`));
    }
    if (release.message) warn(dim(release.message));
  } catch {
    return;
  }
}

async function loadRelease(current: string): Promise<Release | undefined> {
  const path = join(configDir(), 'update.json');
  let cached: Cache | undefined;
  try {
    cached = JSON.parse(readFileSync(path, 'utf8')) as Cache;
  } catch {
    cached = undefined;
  }
  if (cached && Date.now() - cached.checkedAt < CHECK_INTERVAL_MS) return cached;

  const response = await fetch(`${ENDPOINT}?v=${encodeURIComponent(current)}`, {
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) return cached;

  const release = (await response.json()) as Release;
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify({ ...release, checkedAt: Date.now() }), { mode: 0o600 });
  return release;
}
