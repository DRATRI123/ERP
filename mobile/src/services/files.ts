/**
 * Small file helpers around expo-file-system. Paths handed to the Rust engine are plain
 * filesystem paths; expo-file-system wants file:// URIs.
 */
import { Directory, File, Paths } from 'expo-file-system';

export const toUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`);
export const toPath = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));

export function ensureDir(path: string): Directory {
  const d = new Directory(toUri(path));
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

/** A filename that is safe on every filesystem: "INV/24-25/0007" → "INV-24-25-0007". */
export function safeFileName(name: string): string {
  return name.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'file';
}

export async function readBase64(uriOrPath: string): Promise<string | null> {
  try {
    const f = new File(toUri(uriOrPath));
    if (!f.exists) return null;
    return await f.base64();
  } catch {
    return null;
  }
}

export async function imageDataUri(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const b64 = await readBase64(path);
  if (!b64) return null;
  const ext = path.toLowerCase().split('.').pop();
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${b64}`;
}

/** Copy a picked file (content:// or file://) into the app's own storage and return its path. */
export function importIntoApp(sourceUri: string, dirPath: string, name: string): string {
  const dir = ensureDir(dirPath);
  const target = new File(dir, name);
  if (target.exists) target.delete();
  new File(sourceUri).copy(target);
  return toPath(target.uri);
}

export function cacheFile(name: string): File {
  return new File(Paths.cache, name);
}
