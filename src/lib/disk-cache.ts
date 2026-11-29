import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { deserialize, serialize } from "node:v8";

// The disk tier behind cacheWrap()'s memory tier (see src/lib/cache.ts). Why it exists:
//
//  * Hostinger stops the Node process after 5 minutes without a request ("lsnode: no request in 300 seconds, exit") and may run more
//    than one process at a time. A purely in-process cache is therefore empty on most visits to a quiet site, and every such visit
//    went to Neon — waking the database's compute (billed per active minute) for at least its 5-minute suspend delay.
//  * Files on the app's own disk survive those restarts and are shared by every process, so a page computed once is served from
//    disk until it expires or a writer invalidates it — including by the *other* process (invalidation deletes the file, and the
//    memory tier re-validates against the file's version on every hit).
//
// Values are stored with v8.serialize (the structured-clone format), so Dates, Maps and Buffers come back as the same types the
// memory tier returns — no JSON Date-revival gotcha. Everything here is best-effort: any disk error means "no cache", never a failed
// request. The directory sits inside the deployed release (process.cwd()), so each deploy starts with an empty cache and can never read
// entries written by older code.

export interface DiskEntry {
  value: unknown;
  freshUntil: number;
  staleUntil: number;
}

const MAX_FILES = 1500;
const PRUNE_EVERY_WRITES = 50;
const SAFE_PREFIX_LENGTH = 80;
let writesSincePrune = 0;
let dirReady = false;

export function diskCacheEnabled(): boolean {
  return (
    process.env.CACHE_MEMORY_DISABLED !== "true" &&
    process.env.CACHE_DISK_DISABLED !== "true" &&
    // Unit tests use the memory tier only, unless a test points CACHE_DIR at its own temporary directory.
    (!process.env.VITEST || Boolean(process.env.CACHE_DIR)) &&
    process.env.NEXT_PHASE !== "phase-production-build"
  );
}

export function cacheDir(): string {
  return process.env.CACHE_DIR || path.join(process.cwd(), ".data-cache");
}

/** Filename-safe form of a key: same length as the key (one character each), so a key's file name starts with its prefix's. */
export function safeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9:_.-]/g, "_").replace(/:/g, "~");
}

/** `<readable prefix>__<hash>.bin` — readable for prefix invalidation, hashed so different keys never share a file. */
export function fileNameFor(key: string): string {
  const hash = createHash("sha1").update(key).digest("hex").slice(0, 20);
  return `${safeKey(key).slice(0, SAFE_PREFIX_LENGTH)}__${hash}.bin`;
}

function filePath(key: string): string {
  return path.join(cacheDir(), fileNameFor(key));
}

function ensureDir(): void {
  if (dirReady) return;
  mkdirSync(cacheDir(), { recursive: true });
  dirReady = true;
}

/** The file's version (mtime in ms), or null when there is no file. Cheap: one stat. */
export async function diskVersion(key: string): Promise<number | null> {
  try {
    return (await stat(filePath(key))).mtimeMs;
  } catch {
    return null;
  }
}

export async function diskGet(key: string): Promise<(DiskEntry & { version: number }) | null> {
  try {
    const file = filePath(key);
    const [buffer, info] = await Promise.all([readFile(file), stat(file)]);
    const entry = deserialize(buffer) as DiskEntry & { key?: string };
    if (entry.key !== key) return null; // hash collision or a foreign file: treat as a miss
    return { value: entry.value, freshUntil: entry.freshUntil, staleUntil: entry.staleUntil, version: info.mtimeMs };
  } catch {
    return null;
  }
}

/** Writes atomically (temp file + rename) and returns the new version, or null when nothing could be written. */
export async function diskSet(key: string, entry: DiskEntry): Promise<number | null> {
  try {
    ensureDir();
    const file = filePath(key);
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, serialize({ ...entry, key }));
    await rename(temp, file);
    if (++writesSincePrune >= PRUNE_EVERY_WRITES) {
      writesSincePrune = 0;
      pruneOldest();
    }
    return (await stat(file)).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * Deletes every file whose key starts with one of the prefixes. Synchronous on purpose: callers (writers) don't await invalidation,
 * and the very next read — possibly in the same request — must not find the old file. The directory is small (bounded by MAX_FILES).
 * May delete a few extra entries when two keys map to the same safe prefix; that only costs a recompute.
 */
export function diskInvalidatePrefix(prefixes: string[]): void {
  let names: string[];
  try {
    names = readdirSync(cacheDir());
  } catch {
    return;
  }
  const safePrefixes = prefixes.map((p) => safeKey(p).slice(0, SAFE_PREFIX_LENGTH));
  for (const name of names) {
    if (!name.endsWith(".bin")) continue;
    const readable = name.slice(0, name.lastIndexOf("__"));
    if (safePrefixes.some((p) => readable.startsWith(p))) {
      try {
        unlinkSync(path.join(cacheDir(), name));
      } catch {
        // already gone
      }
    }
  }
}

export function diskDelete(key: string): void {
  try {
    unlinkSync(filePath(key));
  } catch {
    // not there
  }
}

/** Keeps the directory bounded: past MAX_FILES, removes the least recently written fifth (and any stray temp files). */
function pruneOldest(): void {
  try {
    const dir = cacheDir();
    const files = readdirSync(dir).map((name) => {
      const full = path.join(dir, name);
      try {
        return { full, name, mtime: statSync(full).mtimeMs };
      } catch {
        return null;
      }
    }).filter((f): f is { full: string; name: string; mtime: number } => f !== null);
    const now = Date.now();
    for (const f of files) if (f.name.endsWith(".tmp") && now - f.mtime > 60_000) unlinkSync(f.full);
    const entries = files.filter((f) => f.name.endsWith(".bin"));
    if (entries.length <= MAX_FILES) return;
    entries.sort((a, b) => a.mtime - b.mtime);
    for (const f of entries.slice(0, Math.ceil(entries.length / 5))) unlinkSync(f.full);
  } catch {
    // best-effort
  }
}
