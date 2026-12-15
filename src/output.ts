export const EXIT = { ok: 0, runtime: 1, usage: 2, auth: 3, notFound: 4 } as const;

/** A failure with a machine-readable code and the process exit code it maps to. */
export class CliError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly exitCode: number = EXIT.runtime,
  ) {
    super(message);
  }
}

let jsonMode = false;
let colorMode = false;

export function configureOutput(json: boolean, noColor: boolean): void {
  jsonMode = json;
  colorMode = !json && !noColor && !process.env.NO_COLOR && process.stdout.isTTY === true;
}

export function isJsonMode(): boolean {
  return jsonMode;
}

export function dim(text: string): string {
  return colorMode ? `\x1b[2m${text}\x1b[0m` : text;
}

export function bold(text: string): string {
  return colorMode ? `\x1b[1m${text}\x1b[0m` : text;
}

export type RGB = { r: number; g: number; b: number };

export function parseHexColor(value: string | null | undefined): RGB | null {
  if (!value) return null;
  const hex = value.trim().replace(/^#/, '');
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  const n = Number.parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

const COLOR_NAMES: Record<string, RGB> = {
  black: { r: 0, g: 0, b: 0 },
  gray: { r: 128, g: 128, b: 128 },
  grey: { r: 128, g: 128, b: 128 },
  white: { r: 255, g: 255, b: 255 },
  red: { r: 220, g: 38, b: 38 },
  orange: { r: 255, g: 136, b: 0 },
  yellow: { r: 234, g: 179, b: 8 },
  green: { r: 34, g: 197, b: 94 },
  teal: { r: 20, g: 184, b: 166 },
  cyan: { r: 20, g: 184, b: 166 },
  blue: { r: 59, g: 130, b: 246 },
  purple: { r: 147, g: 51, b: 234 },
  pink: { r: 236, g: 72, b: 153 },
  brown: { r: 146, g: 64, b: 14 },
};

const COLOR_BUCKETS: { name: string; rgb: RGB }[] = [
  'black', 'gray', 'white', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'brown',
].map((name) => ({ name, rgb: COLOR_NAMES[name]! }));

function distance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
    }
  }
  return dp[m]![n]!;
}

function rgbDistance(a: RGB, b: RGB): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return dr * dr + dg * dg + db * db;
}

function nearestColorName(rgb: RGB): string {
  let best = COLOR_BUCKETS[0]!;
  let bestDist = rgbDistance(rgb, best.rgb);
  for (const bucket of COLOR_BUCKETS.slice(1)) {
    const dist = rgbDistance(rgb, bucket.rgb);
    if (dist < bestDist) {
      best = bucket;
      bestDist = dist;
    }
  }
  return best.name;
}

function parseColorValue(value: string | null | undefined): RGB | null {
  if (!value) return null;
  const raw = value.trim().toLowerCase();
  if (!raw) return null;
  const hex = parseHexColor(raw) ?? parseHexColor(raw.startsWith('#') ? raw : `#${raw}`);
  if (hex) return hex;
  return COLOR_NAMES[raw] ?? null;
}

export function resolveColor(value: string | null | undefined): RGB | null {
  return parseColorValue(value);
}

export function resolveColorQuery(query: string): RGB | null {
  const raw = query.trim().toLowerCase();
  if (!raw) return null;
  const exact = parseColorValue(raw);
  if (exact) return exact;
  if (!/^[a-z]+$/.test(raw)) return null;
  let best: { name: string; dist: number } | undefined;
  for (const bucket of COLOR_BUCKETS) {
    const dist = distance(raw, bucket.name);
    if (!best || dist < best.dist) best = { name: bucket.name, dist };
  }
  if (!best) return null;
  const limit = Math.max(1, Math.floor(best.name.length / 2));
  return best.dist <= limit ? COLOR_NAMES[best.name]! : null;
}

export function colorBucketName(value: string | null | undefined): string | null {
  const rgb = parseColorValue(value);
  return rgb ? nearestColorName(rgb) : null;
}

export function colorQueryBucket(query: string): string | null {
  const rgb = resolveColorQuery(query);
  return rgb ? nearestColorName(rgb) : null;
}

function supportsTrueColor(): boolean {
  const value = (process.env.COLORTERM ?? '').toLowerCase();
  return value === 'truecolor' || value === '24bit';
}

function rgbToAnsi256(r: number, g: number, b: number): number {
  if (r === g && g === b) {
    if (r < 8) return 16;
    if (r > 248) return 231;
    return Math.round(((r - 8) / 247) * 24) + 232;
  }
  const toCube = (value: number) => Math.round((value / 255) * 5);
  return 16 + 36 * toCube(r) + 6 * toCube(g) + toCube(b);
}

export function paint(text: string, color: string | null | undefined): string {
  const rgb = resolveColor(color);
  if (!rgb || !colorMode) return text;
  const { r, g, b } = rgb;
  const code = supportsTrueColor() ? `38;2;${r};${g};${b}` : `38;5;${rgbToAnsi256(r, g, b)}`;
  return `\x1b[${code}m${text}\x1b[0m`;
}

export function printJson(value: unknown): void {
  process.stdout.write(JSON.stringify(value) + '\n');
}

export function print(line = ''): void {
  process.stdout.write(line + '\n');
}

export function warn(line: string): void {
  process.stderr.write(line + '\n');
}

/** Prints rows left-aligned into columns sized to their widest visible cell. */
export function printTable(rows: string[][]): void {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, i) => {
      widths[i] = Math.max(widths[i] ?? 0, visibleWidth(cell));
    });
  }
  for (const row of rows) {
    const line = row
      .map((cell, i) => (i === row.length - 1 ? cell : cell + ' '.repeat((widths[i] ?? 0) - visibleWidth(cell))))
      .join('  ')
      .trimEnd();
    print(line);
  }
}

function visibleWidth(text: string): number {
  return text.replace(/\x1b\[[0-9;]*m/g, '').length;
}
