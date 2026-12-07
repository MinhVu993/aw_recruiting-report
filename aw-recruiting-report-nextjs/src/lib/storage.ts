import fs from "node:fs/promises";
import path from "node:path";

export const STORAGE_SUBDIR = "aw-recruiting-report";
const DEFAULT_PUBLIC_STORAGE_URL = "http://gmo021.cansportsvg.com/storage";

const EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function getContentTypeFromFilename(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  return EXT_TO_MIME[ext] || "application/octet-stream";
}

/**
 * Resolve configured storage path into an absolute directory path.
 * Anchors relative paths on static "storage" under process.cwd() to avoid Next.js standalone full-project tracing warnings.
 */
export function resolveStorageDir(customPath?: string): string {
  const dir = (customPath || "./storage").trim();
  if (path.isAbsolute(dir)) {
    return path.normalize(dir);
  }
  const sub = dir.replace(/^\.?[\\/]?(storage)?[\\/]?/, "");
  return sub
    ? path.join(process.cwd(), "storage", sub)
    : path.join(process.cwd(), "storage");
}

function getLocalStorageBase(): string {
  const envStorage = (process.env.STORAGE_PATH || "").trim();
  const baseStorage =
    process.env.LOCAL_STORAGE_PATH ||
    (envStorage && !/^https?:\/\//i.test(envStorage) ? envStorage : "./storage");
  return resolveStorageDir(baseStorage);
}

/**
 * Return primary local/mounted storage directory: `<STORAGE_PATH>/aw-recruiting-report`.
 */
export function getAppStorageDir(): string {
  return path.join(getLocalStorageBase(), STORAGE_SUBDIR);
}

function normalizeSafeSegments(subPath: string): string[] | null {
  const trimmed = subPath.trim().replace(/^\/+/, "");
  if (!trimmed || trimmed.includes("\0") || /^[a-zA-Z]:/.test(trimmed)) {
    return null;
  }
  const rawSegments = trimmed.split(/[\\/]+/).filter(Boolean);
  if (rawSegments.length === 0) return null;
  for (const seg of rawSegments) {
    if (seg === "." || seg === ".." || seg.includes(":")) {
      return null;
    }
  }
  return rawSegments;
}

function resolveSafeFileInDir(baseDir: string, segments: string[]): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, ...segments);
  const rel = path.relative(resolvedBase, resolvedTarget);
  if (
    !resolvedTarget.startsWith(resolvedBase + path.sep) ||
    !rel ||
    rel.startsWith("..") ||
    path.isAbsolute(rel)
  ) {
    return null;
  }
  return resolvedTarget;
}

/**
 * Save a file buffer into `<STORAGE_PATH>/aw-recruiting-report/<fileName>` and return metadata + API URL.
 */
export async function saveFileToStorage(
  buffer: Buffer,
  fileName: string
): Promise<{ filePath: string; relativePath: string; url: string }> {
  const segments = normalizeSafeSegments(fileName);
  if (!segments || segments.length !== 1) {
    throw new Error("Invalid file name");
  }
  const cleanName = segments[0];
  const targetDir = getAppStorageDir();

  try {
    await fs.mkdir(targetDir, { recursive: true });
  } catch (err: any) {
    if (err?.code !== "EEXIST") {
      throw err;
    }
  }

  const filePath = path.join(targetDir, cleanName);
  await fs.writeFile(filePath, buffer);

  const relativePath = `${STORAGE_SUBDIR}/${cleanName}`;
  return {
    filePath,
    relativePath,
    url: `/api/storage/${relativePath}`,
  };
}

/**
 * Read a file from local/mounted `<STORAGE_PATH>`, with fallback to `public/uploads` and remote `NEXT_PUBLIC_STORAGE_URL`.
 */
export async function readStorageFileBuffer(
  subPath: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const segments = normalizeSafeSegments(subPath);
  if (!segments) return null;

  const fileName = segments[segments.length - 1];
  const contentType = getContentTypeFromFilename(fileName);

  // 1. Primary local / Docker mounted storage (/app/storage)
  const localBase = getLocalStorageBase();
  const storageCandidateSegments: string[][] = [segments];
  if (segments[0] !== STORAGE_SUBDIR) {
    storageCandidateSegments.push([STORAGE_SUBDIR, ...segments]);
  }

  for (const cand of storageCandidateSegments) {
    const safePath = resolveSafeFileInDir(localBase, cand);
    if (!safePath) continue;
    try {
      const buffer = await fs.readFile(safePath);
      if (buffer.length > 0) {
        return { buffer, contentType };
      }
    } catch {
      // Try next candidate
    }
  }

  // 2. Fallback to legacy local uploads (`public/uploads/...`)
  const legacyUploadsBase = path.join(process.cwd(), "public", "uploads");
  const uploadCandidateSegments: string[][] = [segments];
  if (segments[0] === STORAGE_SUBDIR && segments.length > 1) {
    uploadCandidateSegments.push(segments.slice(1));
  }

  for (const cand of uploadCandidateSegments) {
    const safePath = resolveSafeFileInDir(legacyUploadsBase, cand);
    if (!safePath) continue;
    try {
      const buffer = await fs.readFile(safePath);
      if (buffer.length > 0) {
        return { buffer, contentType };
      }
    } catch {
      // Try next candidate
    }
  }

  // 3. Fallback to remote HTTP/HTTPS storage URL (STORAGE_PATH remote or NEXT_PUBLIC_STORAGE_URL)
  const remoteCandidates = new Set<string>();
  const envStorage = (process.env.STORAGE_PATH || "").trim();
  if (/^https?:\/\//i.test(envStorage)) {
    remoteCandidates.add(envStorage.replace(/\/+$/, ""));
  }
  const publicStorageUrl = (
    process.env.NEXT_PUBLIC_STORAGE_URL ?? DEFAULT_PUBLIC_STORAGE_URL
  ).trim();
  if (/^https?:\/\//i.test(publicStorageUrl)) {
    remoteCandidates.add(publicStorageUrl.replace(/\/+$/, ""));
  }

  const relPath = segments.map((s) => encodeURIComponent(s)).join("/");
  const relWithSubdir =
    segments[0] === STORAGE_SUBDIR ? relPath : `${STORAGE_SUBDIR}/${relPath}`;
  const relPaths = Array.from(new Set([relPath, relWithSubdir]));

  for (const baseUrl of remoteCandidates) {
    for (const rel of relPaths) {
      try {
        const res = await fetch(`${baseUrl}/${rel}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) continue;
        const arrBuf = await res.arrayBuffer();
        if (arrBuf.byteLength > 0) {
          return {
            buffer: Buffer.from(arrBuf),
            contentType: res.headers.get("content-type") || contentType,
          };
        }
      } catch {
        // Try next candidate
      }
    }
  }

  return null;
}

