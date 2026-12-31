export function normalize(path: string): string {
  if (!path.startsWith('/')) path = '/' + path;
  // Remove trailing slash (except root)
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  // Collapse double slashes
  return path.replace(/\/+/g, '/');
}

export function dirname(path: string): string {
  const normalized = normalize(path);
  const lastSlash = normalized.lastIndexOf('/');
  if (lastSlash <= 0) return '/';
  return normalized.slice(0, lastSlash);
}

export function basename(path: string): string {
  const normalized = normalize(path);
  const lastSlash = normalized.lastIndexOf('/');
  return normalized.slice(lastSlash + 1);
}

export function extname(path: string): string {
  const name = basename(path);
  const dotIndex = name.lastIndexOf('.');
  if (dotIndex <= 0) return '';
  return name.slice(dotIndex);
}

export function join(...parts: string[]): string {
  return normalize(parts.join('/'));
}

/** `path` seen from the folder `base`, without "." and ".." segments. */
export function resolvePath(base: string, path: string): string {
  const resolved: string[] = [];
  for (const segment of `${base}/${path}`.split('/')) {
    if (segment === '..') resolved.pop();
    else if (segment && segment !== '.') resolved.push(segment);
  }
  return '/' + resolved.join('/');
}

/** Whether a file or one of its folders is hidden. Finder adds `__MACOSX` to ZIPs. */
export function isHiddenPath(path: string): boolean {
  return path.split('/').some((s) => s === '__MACOSX' || s.startsWith('.'));
}

/** Whether `target` is `root` or inside it. */
export function isPathUnder(target: string, root: string): boolean {
  return target === root || target.startsWith(root + '/');
}

/** `path` after `oldRoot` became `newRoot`. It must be under `oldRoot`. */
export function remapPath(path: string, oldRoot: string, newRoot: string): string {
  return newRoot + path.slice(oldRoot.length);
}

/** Why a typed file or folder name (not a path) cannot be used, or null. */
export function validateFileName(name: string): string | null {
  if (name.length === 0) return 'Name cannot be empty.';
  if (name.length > 255) return 'Name is too long.';
  if (name === '.' || name === '..') return 'Name cannot be "." or "..".';
  if (name.startsWith('.')) return 'Name cannot start with a dot.';
  if (/[\\/\x00-\x1f]/.test(name)) {
    return 'Name cannot contain / \\ or control characters.';
  }
  return null;
}

/**
 * The first name that is not taken: `baseStem`, then `_2`, `_3`, ... after it.
 * A number at its end is counted on. `duplicate` skips `baseStem` itself.
 */
export async function nextAvailableStem(
  baseStem: string,
  isTaken: (stem: string) => Promise<boolean>,
  { duplicate = false } = {},
): Promise<string> {
  const numbered = /^(.+?)_(\d+)$/.exec(baseStem);
  const root = numbered?.[1] ?? baseStem;
  const first = Number(numbered?.[2] ?? 1) + (duplicate ? 1 : 0);
  for (let i = 0; i < 10000; i++) {
    const n = first + i;
    const stem = n === 1 ? root : `${root}_${n}`;
    if (!(await isTaken(stem))) return stem;
  }
  throw new Error("Could not find an available file name");
}

/** The path of `toPath` relative to the folder `fromDir`. */
export function relativePath(fromDir: string, toPath: string): string {
  const from = fromDir.split('/').filter(Boolean);
  const to = toPath.split('/').filter(Boolean);
  let common = 0;
  while (common < from.length && from[common] === to[common]) common++;
  return [...from.slice(common).fill('..'), ...to.slice(common)].join('/');
}
