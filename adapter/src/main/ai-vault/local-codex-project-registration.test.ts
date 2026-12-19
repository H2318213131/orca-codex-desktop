import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { expect, it } from 'vitest'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import { Store } from '../persistence/loading-store/store'
import { closeTestStores, createSqliteTestStore } from '../persistence/persistence-test-harness'
import { RuntimeRepositoryRegistrationController } from '../runtime/repositories/runtime-repository-registration-controller'
import { createProjectRegistration, projectRootKey } from './local-codex-project-registration'

it.runIf(process.platform === 'win32')(
  'registers eligible roots in either view and respects manual removal after restart',
  async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'codex-project-')))
    try {
      const file = join(dir, 'seen.json')
      const old = join(dir, 'old')
      const folder = join(dir, 'folder')
      const git = join(dir, 'git')
      const linked = join(dir, 'linked')
      for (const path of [old, folder, git, linked]) {
        await mkdir(path)
      }
      await gitExecFileAsync(['init'], { cwd: git })
      await writeFile(join(linked, '.git'), 'gitdir: ../git/.git/worktrees/linked')
      const runtime = (profile: string) => {
        const store = createSqliteTestStore(Store, { dataFile: join(dir, profile, 'data.json') })
        const registrations = new RuntimeRepositoryRegistrationController({
          getStore: () => store,
          invalidateResolvedWorktrees: () => {},
          invalidateWorktreeScan: () => {},
          notifyReposChanged: () => {}
        })
        return {
          addRepo: registrations.add.bind(registrations),
          listVisibleRepos: () => store.getRepos()
        }
      }
      const first = runtime('first')
      const list = {
        desktop: true,
        workspaceView: true,
        skipped: 0,
        threads: [],
        projects: [old, folder, git, linked, 'D:\\', '\\\\server\\share'].map((root, i) => ({
          root,
          id: String(i),
          name: String(i),
          revision: 'ready'
        }))
      }
      await createProjectRegistration(first, file)(list)
      expect(first.listVisibleRepos()).toHaveLength(0)
      await writeFile(file, JSON.stringify([projectRootKey(old)]))
      const sync = createProjectRegistration(first, file)
      await sync({ ...list, desktop: false })
      expect(first.listVisibleRepos()).toHaveLength(0)
      await sync({ ...list, workspaceView: false, projects: list.projects.slice(0, 2) })
      expect(first.listVisibleRepos().map((repo) => normalize(repo.path))).toEqual([folder])
      await Promise.all([sync(list), sync(list)])
      expect(
        first
          .listVisibleRepos()
          .map((r) => r.kind)
          .sort()
      ).toEqual(['folder', 'git'])
      expect(
        first
          .listVisibleRepos()
          .map((r) => normalize(r.path))
          .sort()
      ).toEqual([folder, git])
      const empty = runtime('empty')
      const restarted = createProjectRegistration(empty, file)
      await restarted({ ...list, workspaceView: false })
      await restarted(list)
      expect(empty.listVisibleRepos()).toHaveLength(0)
    } finally {
      await closeTestStores()
      await rm(dir, { recursive: true, force: true, maxRetries: 3 })
    }
  }
)
