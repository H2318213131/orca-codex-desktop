import { expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  groupLocalCodexThreads,
  type LocalCodexList
} from '../../shared/ai-vault/contracts/local-codex-history'
import { placeCodexThreads, workspaceBands } from '../../shared/ai-vault/local-codex-placement'
import { createWorkspaceLookup } from './local-codex-worktree'
import { recentCodexThreads } from '../../shared/ai-vault/local-codex-recent'
import { changeLayout } from './local-codex-layout'

const base = { id: 't', group: 'p', title: '', project: 'Repo', archived: false, updated: 1 }
const project = { id: 'p', name: 'Repo', root: 'D:/Repo' }
const list: LocalCodexList = {
  workspaceView: true,
  desktop: true,
  projects: [project],
  skipped: 0,
  threads: [base]
}
it('keeps the recent shortcuts global without changing checkout order or exposing archived rows', () => {
  const threads = Array.from({ length: 12 }, (_, i) => ({
    ...base,
    id: String(i),
    updated: i,
    order: i
  }))
  const source: LocalCodexList = {
    ...list,
    threads: [
      ...threads,
      { ...base, id: 'hidden', updated: 99, archived: true },
      { ...base, id: 'unavailable', updated: 90, access: 'unavailable' },
      { ...base, id: 'chat', group: 'chats', activity: { state: 'done', at: 12 } }
    ]
  }
  const placed = placeCodexThreads(source, [{ worktreeId: 'w', path: project.root }])
  const groups = groupLocalCodexThreads(
    placed.separate,
    placed.separate.threads.filter((t) => !t.archived),
    true,
    source
  )
  expect(groups.get('recent')?.map((t) => t.id)).toEqual([
    'chat',
    '11',
    '10',
    '9',
    '8',
    '7',
    '6',
    '5',
    '4',
    '3'
  ])
  expect(groups.get('recent')?.[1]).toBe(threads[11])
  expect(placed.attached.get('w')?.threads[0]?.id).toBe('0')
  expect(groupLocalCodexThreads(source, threads).has('recent')).toBe(false)
})
it('keeps the exact rolling boundary, including a newly active old chat, without applying the count cap', () => {
  const now = 10 * 86400000
  const rows = Array.from({ length: 15 }, (_, i) => ({
    ...base,
    id: String(i),
    updated: now - i * 86400000
  }))
  const layout = changeLayout(
    list,
    { archived: [], projects: [], groups: [] },
    { kind: 'recentRange', range: '24h' }
  )
  expect(recentCodexThreads(rows, layout.recentRange, now).map((r) => r.id)).toEqual(['0', '1'])
  expect(recentCodexThreads(rows, '3d', now).map((r) => r.id)).toEqual(['0', '1', '2', '3'])
  expect(recentCodexThreads(rows, '30d', now)).toHaveLength(15)
  expect(recentCodexThreads(rows, '5', now)).toHaveLength(5)
})
it('routes cross-drive checkouts once, preserves group and never attaches to SSH or duplicate paths', () => {
  const path = 'C:/Worktrees/a/repo'
  const main = { worktreeId: 'main', path: 'd:\\repo\\' }
  const work = { worktreeId: 'work', path: 'c:\\worktrees\\A\\Repo' }
  const ssh = { ...work, worktreeId: 'remote', hostId: 'ssh' }
  const branch = {
    ...base,
    id: 'branch',
    workspace: { path, repo: project.root, label: 'feature' }
  }
  const threads = [
    base,
    branch,
    { ...branch, id: 'pin', pinned: true },
    { ...branch, id: 'archive', archived: true },
    { ...branch, id: 'chat', group: 'chats' }
  ]
  const input = { ...list, threads }
  const layout = placeCodexThreads(input, [main, ssh, work])
  expect(layout.attached.get('work')?.threads).toEqual([branch])
  expect(layout.attached.get('work')?.projects).toEqual([])
  expect(layout.attached.get('main')?.threads).toEqual([base])
  expect(layout.separate.threads.map((r) => r.id)).toEqual(['pin', 'archive', 'chat'])
  const ambiguous = placeCodexThreads(input, [main, ssh, work, { ...work, worktreeId: 'other' }])
  expect([...ambiguous.attached.keys()]).toEqual(['main'])
  expect(
    workspaceBands(ambiguous.attached.get('main')!.threads, true, main.path).map((g) =>
      g.items.map((r) => r.id)
    )
  ).toEqual([['t'], ['branch']])
  expect(
    placeCodexThreads({ ...input, workspaceView: false }, [main, work]).separate.threads
  ).toEqual(threads)
})
it('requires the Git backlink to identify a linked checkout and separates missing historical folders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codex-checkout-'))
  try {
    const repo = join(root, 'repo')
    const git = join(repo, '.git', 'worktrees', 'example')
    const path = join(root, 'external', 'repo')
    const sub = join(path, 'src')
    await mkdir(git, { recursive: true })
    await mkdir(sub, { recursive: true })
    await writeFile(join(path, '.git'), `gitdir: ${git}\n`)
    await writeFile(join(git, 'HEAD'), 'ref: refs/heads/feature\n')
    await writeFile(join(git, 'commondir'), '../..\n')
    await writeFile(join(git, 'gitdir'), `${join(path, '.git')}\n`)
    const paths = new Map([['t', sub]])
    const good = await createWorkspaceLookup()(
      { ...list, threads: [base, { ...base, id: 'side', sideParent: base.id, updated: 2 }] },
      paths
    )
    expect(good.threads[0]?.workspace).toEqual({ path, repo, label: 'feature' })
    const placed = placeCodexThreads(good, [{ worktreeId: 'linked', path }])
    expect(placed.attached.get('linked')?.threads.map((row) => row.id)).toEqual(['t', 'side'])
    const grouped = groupLocalCodexThreads(good, good.threads, true, good)
    expect(grouped.get('p')?.map((row) => row.id)).toEqual(['t', 'side'])
    expect(grouped.get('recent')?.map((row) => row.id)).toEqual(['side', 't'])
    await writeFile(join(git, 'gitdir'), `${join(repo, '.git')}\n`)
    expect((await createWorkspaceLookup()(list, paths)).threads[0]?.workspace?.repo).toBeUndefined()
    paths.set('t', join(root, 'missing'))
    expect((await createWorkspaceLookup()(list, paths)).threads[0]?.workspace?.missing).toBe(true)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})
