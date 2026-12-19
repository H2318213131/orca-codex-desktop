import { createHash } from 'node:crypto'
import { lstat, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { LocalCodexList } from '../../shared/ai-vault/contracts/local-codex-history'
import { localCodexRoot } from '../../shared/ai-vault/local-codex-workspace-draft'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { getRepoExecutionHostId } from '../../shared/execution-host/execution-host'
import { normalizeRuntimePathForComparison as normalize } from '../../shared/file-access/cross-platform-path'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { inspectCodexWorktree } from './local-codex-worktree'

type Registration = Pick<OrcaRuntimeService, 'addRepo' | 'listVisibleRepos'>

export function projectRootKey(root: string) {
  return createHash('sha256').update(normalize(root)).digest('hex')
}

async function projectKind(root: string) {
  if (!(await lstat(root)).isDirectory() || normalize(await realpath(root)) !== normalize(root)) {
    return
  }
  const git = await lstat(join(root, '.git')).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return null
  })
  if (!git) {
    return 'folder'
  }
  // A linked checkout belongs to its original repo, never register it as another project.
  if (!git.isDirectory()) {
    return
  }
  const info = await inspectCodexWorktree(root)
  return info?.repo && normalize(info.repo) === normalize(root) ? 'git' : undefined
}

// The profile opts in independently of the sidebar view. Keep registered roots after manual removal.
export function createProjectRegistration(
  runtime: Registration,
  file = join(getAppEnvironment().getPath('userData'), 'codex-workspace-projects.json')
) {
  let known: Set<string> | null | undefined
  let busy = false
  const retryAt = new Map<string, number>()
  return async (list: LocalCodexList) => {
    if (busy || !list.desktop || known === null) {
      return
    }
    busy = true
    try {
      if (!known) {
        const saved: unknown = JSON.parse(await readFile(file, 'utf8'))
        if (
          !Array.isArray(saved) ||
          !saved.every((k) => typeof k === 'string' && /^[a-f0-9]{64}$/.test(k))
        ) {
          known = null
          return
        }
        known = new Set(saved)
      }
      for (const project of list.projects) {
        const root = localCodexRoot(project.root)
        if (!root || !project.revision) {
          continue
        }
        const key = projectRootKey(root)
        if (known.has(key) || (retryAt.get(key) ?? 0) > Date.now()) {
          continue
        }
        try {
          const exists = runtime
            .listVisibleRepos()
            .some(
              (repo) =>
                getRepoExecutionHostId(repo) === 'local' && normalize(repo.path) === normalize(root)
            )
          if (!exists) {
            const kind = await projectKind(root)
            if (!kind) {
              retryAt.set(key, Date.now() + 60_000)
              continue
            }
            await runtime.addRepo(root, kind, 'local', project.name, { preserveExistingKind: true })
          }
          await writeFile(`${file}.tmp`, JSON.stringify([...known, key]), { mode: 0o600 })
          await rename(`${file}.tmp`, file)
          known.add(key)
          retryAt.delete(key)
        } catch {
          retryAt.set(key, Date.now() + 60_000)
          console.warn('[codex] Local project registration deferred')
        }
      }
    } catch {
      known = null
    } finally {
      busy = false
    }
  }
}
