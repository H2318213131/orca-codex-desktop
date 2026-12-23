import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { desktopCatalog } from './local-codex-catalog'
import { desktopPageEndpoint } from './local-codex-page-endpoint'
import { projectFiles } from './local-codex-project-files'
import { liveFileProject } from './local-codex-project-scope'

it('requires a unique local main window even with detached pages open', () => {
  const port = 12345
  const main = {
    type: 'page',
    url: 'app://-/index.html?main',
    webSocketDebuggerUrl: 'ws://127.0.0.1:12345/devtools/page/main'
  }
  const panel = {
    ...main,
    url: 'app://-/detached-window.html',
    webSocketDebuggerUrl: 'ws://127.0.0.1:12345/devtools/page/panel'
  }
  const overlay = {
    ...panel,
    url: 'app://-/index.html?initialRoute=%2Favatar-overlay'
  }
  expect(desktopPageEndpoint([overlay, panel, main], port)).toBe(main.webSocketDebuggerUrl)
  expect(() => desktopPageEndpoint([overlay], port)).toThrow()
  expect(() => desktopPageEndpoint([main, { ...panel, url: 'app://-/index.html' }], port)).toThrow()
  expect(() => desktopPageEndpoint([panel], port)).toThrow()
  expect(() => desktopPageEndpoint([main, main], port)).toThrow()
  expect(() => desktopPageEndpoint([main], port + 1)).toThrow()
})

it('uses the live assigned project for documents without giving access to a different working directory', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orca-html-'))
  await mkdir(join(home, 'sqlite'))
  const db = new DatabaseSync(join(home, 'sqlite', 'codex.db'))
  try {
    const owner = randomUUID()
    const cwd = join(home, 'worktree'),
      root = join(home, 'project')
    await mkdir(cwd)
    await mkdir(join(root, 'docs'), { recursive: true })
    await mkdir(join(cwd, 'docs'))
    const file = 'docs/教程.html'
    await writeFile(join(root, file), '<h1>图文教程</h1>')
    await writeFile(join(cwd, file), 'other')
    db.exec(
      'CREATE TABLE local_thread_catalog(host_id TEXT,thread_id TEXT,display_title TEXT,cwd TEXT,project_id TEXT,source_recency_at REAL,source_created_at REAL,missing_candidate INTEGER)'
    )
    db.prepare("INSERT INTO local_thread_catalog VALUES ('local',?,'fixture',?,'p',0,0,0)").run(
      owner,
      cwd
    )
    const catalog = await desktopCatalog(home)
    const call = async () => ({
      status: 'ok',
      order: ['p'],
      rows: [{ id: 'p', name: 'Project', rootPaths: [root] }]
    })
    const project = await liveFileProject(catalog, owner, cwd, call)
    expect(project).toEqual({ id: 'p', root })
    const preview = (path: string) =>
      projectFiles(project!.root, { kind: 'preview', id: owner, path }, call)
    expect((await preview(file)).text).toBe('<h1>图文教程</h1>')
    const target = join(root, file)
    const link = process.platform === 'win32' ? `/${target.replaceAll('\\', '/')}` : target
    expect((await preview(link)).path).toBe(file)
    await expect(preview(join(cwd, file))).rejects.toThrow()
    expect(await liveFileProject(catalog, owner, root, call)).toBeUndefined()
    expect(
      await liveFileProject(catalog, owner, cwd, async () => ({
        status: 'ok',
        order: [],
        rows: []
      }))
    ).toBeUndefined()
    expect(
      await liveFileProject(catalog, owner, cwd, async () => ({ status: 'unavailable' }))
    ).toBeUndefined()
  } finally {
    db.close()
    await rm(home, { recursive: true, force: true })
  }
})
