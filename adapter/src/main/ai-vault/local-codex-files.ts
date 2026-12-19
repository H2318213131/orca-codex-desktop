import { lstat, readdir, realpath, readFile } from 'node:fs/promises'
import { basename, join, resolve, isAbsolute } from 'node:path'
import { splitTranscriptStreamLines } from '../native-chat/transcript-streaming/transcript-stream-lines'
import { codexPhysicalRolloutId } from '../native-chat/transcript-history/codex/codex-rollout-history-source'
import { readCodexRolloutBytes } from '../native-chat/transcript-history/codex/codex-rollout-history-stream'
import { asRecord } from './parsing/session-record-fields'
import { setTimeout as delay } from 'node:timers/promises'
export type FileEntry = {
  path: string
  revision: string
  updated: number
  archived: boolean
  size: bigint
}
export const unavailable = () =>
  new Error('Local Codex history is unavailable or changed. Refresh the list.')
export const local = (path: string) => isAbsolute(path) && !/^[\\/]{2}/.test(path)
const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 1024) : '')

export async function regular(path: string) {
  const info = await lstat(path, { bigint: true })
  if (!info.isFile() || info.nlink !== 1n || resolve(await realpath(path)) !== resolve(path)) {
    throw unavailable()
  }
  return {
    revision: [path, info.dev, info.ino, info.ctimeNs, info.mtimeNs, info.size].join('|'),
    updated: Number(info.mtimeMs),
    size: info.size
  }
}

class GrowingTranscript extends Error {
  constructor() {
    super('LOCAL_CODEX_REFRESH_BUSY')
  }
}

export function checkRevision(before: string, after: string) {
  if (before === after) {
    return
  }
  // regular() ends each revision with ctime, mtime and size, after the file identity.
  const old = before.split('|')
  const next = after.split('|')
  if (
    old.slice(0, -3).join('|') === next.slice(0, -3).join('|') &&
    BigInt(next.at(-1)!) > BigInt(old.at(-1)!)
  ) {
    throw new GrowingTranscript()
  }
  throw unavailable()
}

export async function retryGrowingTranscript<T>(read: () => Promise<T>): Promise<T> {
  for (const wait of [60, 180]) {
    try {
      return await read()
    } catch (error) {
      if (!(error instanceof GrowingTranscript)) {
        throw error
      }
      await delay(wait)
    }
  }
  return read()
}

export async function localHistoryRoot(home: string) {
  if (!local(home)) {
    throw unavailable()
  }
  const root = await realpath(home)
  if (!local(root)) {
    throw unavailable()
  }
  return root
}

export async function discover(root: string) {
  const files = new Map<string, FileEntry>()
  const conflicts = new Set<string>()
  let skipped = 0
  async function walk(dir: string, archived: boolean, depth: number) {
    if ((await lstat(dir)).isSymbolicLink() || resolve(await realpath(dir)) !== resolve(dir)) {
      throw unavailable()
    }
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory() && depth < 3 && /^\d{2,4}$/.test(entry.name)) {
        await walk(path, archived, depth + 1).catch(() => {
          skipped++
        })
        continue
      }
      const id = codexPhysicalRolloutId(path)
      if (!id || conflicts.has(id)) {
        continue
      }
      const info = await regular(path).catch(() => null)
      if (!info) {
        skipped++
        continue
      }
      const old = files.get(id)
      if (old && old.path.replace(/\.zst$/, '') !== path.replace(/\.zst$/, '')) {
        files.delete(id)
        conflicts.add(id)
        skipped++
        continue
      }
      if (!old || !path.endsWith('.zst')) {
        files.set(id, { path, archived, ...info })
      }
    }
  }
  for (const name of ['sessions', 'archived_sessions']) {
    await walk(join(root, name), name === 'archived_sessions', 0).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') {
          skipped++
        }
      }
    )
  }
  return { files, skipped }
}

function metadata(path: string, meta: Record<string, unknown> | null) {
  const owner = basename(path)
    .match(/T\d{2}-\d{2}-\d{2}-([\da-f-]{36})/i)?.[1]
    .toLowerCase()
  if (
    !meta ||
    text(meta.id).toLowerCase() !== owner ||
    meta.parent_thread_id ||
    meta.parentThreadId ||
    meta.attached_thread ||
    /^(subagent|internal|guardian_review|memory_consolidation)/i.test(
      text(meta.thread_source) || text(meta.source)
    ) ||
    (typeof meta.source === 'object' &&
      meta.source &&
      ('subAgent' in meta.source || 'subagent' in meta.source))
  ) {
    throw unavailable()
  }
  return meta
}

export function check(
  path: string,
  raw: Record<string, unknown> | null,
  allowed?: ReadonlySet<string>
) {
  const meta = metadata(path, raw)
  if ((meta.account_scoped || meta.accountScoped) && !allowed?.has(text(meta.id).toLowerCase())) {
    throw unavailable()
  }
  return meta
}

async function* firstLine(path: string) {
  for await (const chunk of readCodexRolloutBytes(path)) {
    const end = chunk.indexOf(10)
    if (end === -1) {
      yield chunk
      continue
    }
    yield chunk.subarray(0, end + 1)
    return
  }
}

export async function header(file: FileEntry) {
  for await (const row of splitTranscriptStreamLines(firstLine(file.path), 2 * 1024 * 1024)) {
    if (!row.line.trim()) {
      continue
    }
    if (!row.terminated) {
      throw unavailable()
    }
    const record = JSON.parse(row.line)
    const meta = metadata(file.path, record.type === 'session_meta' ? record.payload : null)
    return {
      owner: text(meta.id).toLowerCase(),
      project: text(meta.cwd),
      title: text(meta.thread_name) || text(meta.title),
      restricted: Boolean(meta.account_scoped || meta.accountScoped),
      parent: text(asRecord(meta.history_base)?.thread_id).toLowerCase()
    }
  }
  throw unavailable()
}

export async function titles(root: string) {
  const result = new Map<string, string>()
  const path = join(root, 'session_index.jsonl')
  const info = await regular(path).catch(() => null)
  if (!info || info.size > 16n * 1024n * 1024n) {
    return result
  }
  for (const line of (await readFile(path, 'utf8')).split('\n')) {
    try {
      const row = JSON.parse(line)
      if (text(row.thread_name)) {
        result.set(text(row.id).toLowerCase(), text(row.thread_name))
      }
    } catch {
      continue
    }
  }
  return result
}
