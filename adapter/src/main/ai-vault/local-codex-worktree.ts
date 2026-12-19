import { basename, dirname, join, normalize, resolve } from 'node:path'
import { lstat, readFile } from 'node:fs/promises'
import { findEnclosingGitDir } from '../git/source-control/resolve-git-dir'
import { normalizeRuntimePathForComparison as key } from '../../shared/file-access/cross-platform-path'
import type {
  LocalCodexList,
  LocalCodexThread
} from '../../shared/ai-vault/contracts/local-codex-history'
import { local } from './local-codex-files'

type Hint = LocalCodexThread['workspace']

async function metadata(path: string) {
  const stat = await lstat(path)
  if (!stat.isFile() || stat.size > 8192) {
    return ''
  }
  return (await readFile(path, 'utf8')).trim()
}

export async function inspectCodexWorktree(cwd: string): Promise<Hint> {
  const git = await findEnclosingGitDir(cwd)
  if (!git || !local(git.gitDir) || !local(git.commonDir)) {
    return
  }
  const { worktreeRoot: path, gitDir, commonDir } = git
  if (!local(path) || basename(commonDir) !== '.git') {
    return
  }
  const repo = dirname(commonDir)
  const linked = key(gitDir) !== key(commonDir)
  if (linked) {
    // Both sides must agree before attributing an external checkout to its parent.
    if (key(dirname(gitDir)) !== key(join(commonDir, 'worktrees'))) {
      return
    }
    const target = await metadata(join(gitDir, 'gitdir'))
    if (!target || key(resolve(gitDir, target)) !== key(join(path, '.git'))) {
      return
    }
  } else if (key(repo) !== key(path)) {
    return
  }
  const head = await metadata(join(gitDir, 'HEAD'))
  const branch = /^ref: refs\/heads\/([^\s\p{Cc}]+)$/u.exec(head)?.[1]
  const label = branch ?? (linked ? `${basename(dirname(path))}/${basename(path)}` : basename(path))
  return { path, repo, label }
}

export function createWorkspaceLookup() {
  const cache = new Map<string, { until: number; result: Promise<Hint> }>()
  function lookup(cwd: string) {
    const id = key(cwd)
    const hit = cache.get(id)
    if (hit && hit.until > Date.now()) {
      return hit.result
    }
    if (cache.size >= 512) {
      cache.delete(cache.keys().next().value!)
    }
    const result = inspectCodexWorktree(cwd)
      .catch(() => undefined)
      .then(async (hint) => {
        if (hint) {
          return hint
        }
        const missing = !(await lstat(cwd).catch(() => null))?.isDirectory()
        const parent = dirname(cwd)
        const label =
          basename(dirname(parent)) === 'worktrees'
            ? `${basename(parent)}/${basename(cwd)}`
            : basename(cwd) || cwd
        return { path: cwd, label, missing }
      })
    cache.set(id, { until: Date.now() + 30000, result })
    return result
  }
  return async (
    list: LocalCodexList,
    directories: ReadonlyMap<string, string>
  ): Promise<LocalCodexList> => {
    const paths = new Map<string, string>()
    for (const row of list.threads) {
      if (row.archived || row.access || row.group === 'chats') {
        continue
      }
      const raw = directories.get(row.sideParent ?? row.id)?.replace(/^\\\\\?\\/, '')
      if (!raw || !local(raw)) {
        continue
      }
      const cwd = normalize(raw)
      if (local(cwd)) {
        paths.set(row.id, cwd)
      }
    }
    const hints = new Map<string, Hint>()
    const unique = [...new Set(paths.values())]
    for (let i = 0; i < unique.length; i += 6) {
      await Promise.all(
        unique.slice(i, i + 6).map(async (cwd) => {
          hints.set(cwd, await lookup(cwd))
        })
      )
    }
    return {
      ...list,
      threads: list.threads.map((row) => {
        const cwd = paths.get(row.id)
        if (!cwd) {
          return row
        }
        const hint = hints.get(cwd)
        return hint && (row.group !== 'other' || hint.repo) ? { ...row, workspace: hint } : row
      })
    }
  }
}
