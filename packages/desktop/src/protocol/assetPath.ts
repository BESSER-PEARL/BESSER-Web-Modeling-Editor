/** Pure path resolution for the `app://` protocol (no Electron import, so it is unit-tested). */
import path from 'node:path';

export type AssetResolution =
  | { kind: 'file'; filePath: string; spaFallback: boolean }
  | { kind: 'not-found' }
  | { kind: 'forbidden' };

/**
 * Map a request path to a file under `root`.
 * - percent-decoding happens once, then the path is normalised; anything escaping `root` is refused
 * - paths without an extension are client-side routes (`/agent-config`) and get `index.html`
 * - `/api/*` belongs to the web deployment's Express server, which the desktop app does not
 *   have; answering it with index.html would hand callers HTML where they expect JSON
 */
export function resolveAssetPath(
  root: string,
  requestPath: string,
  exists: (file: string) => boolean,
): AssetResolution {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return { kind: 'forbidden' };
  }
  if (decoded.includes('\0')) return { kind: 'forbidden' };
  const normalizedRoot = path.resolve(root);
  const relative = decoded.replace(/^[/\\]+/, '');
  const target = path.resolve(normalizedRoot, relative);
  if (target !== normalizedRoot && !target.startsWith(normalizedRoot + path.sep)) return { kind: 'forbidden' };

  if (relative === '' || relative.endsWith('/')) {
    const index = path.join(target, 'index.html');
    return exists(index) ? { kind: 'file', filePath: index, spaFallback: false } : { kind: 'not-found' };
  }
  if (exists(target)) return { kind: 'file', filePath: target, spaFallback: false };
  if (/^api(\/|$)/.test(relative.replace(/\\/g, '/'))) return { kind: 'not-found' };
  if (path.extname(relative) === '') {
    const index = path.join(normalizedRoot, 'index.html');
    return exists(index) ? { kind: 'file', filePath: index, spaFallback: true } : { kind: 'not-found' };
  }
  return { kind: 'not-found' };
}
