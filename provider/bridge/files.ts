import { lstat, realpath } from "node:fs/promises";
import { resolve } from "node:path";

export const unavailable = () =>
  new Error("Local Codex history is unavailable or changed. Refresh the list.");
export async function regular(path: string) {
  const info = await lstat(path, { bigint: true });
  if (!info.isFile() || info.nlink !== 1n || resolve(await realpath(path)) !== resolve(path)) {
    throw unavailable();
  }
  return {
    revision: [path, info.dev, info.ino, info.ctimeNs, info.mtimeNs, info.size].join("|"),
    updated: Number(info.mtimeMs),
    size: info.size,
  };
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function localCodexRoot(root?: string | null) {
  const path = root?.replace(/^\\\\\?\\([a-z]:\\)/i, "$1");
  return path &&
    /^[a-z]:[\\/]/i.test(path) &&
    !/^[a-z]:[\\/]*$/i.test(path) &&
    !/(^|[\\/])\.\.?([\\/]|$)|\p{Cc}/u.test(path)
    ? path
    : undefined;
}

// A command that the native composer didn't claim must not become a paid model prompt.
export function unhandledCodexCommand(text: string) {
  return /^\/[\p{L}\p{N}_:-]+(?=\s|$)/u.exec(text.trimStart())?.[0];
}
