import { it, expect } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { invokeDesktop } from './local-codex-page'
import { liveProjectLayout } from './local-codex-catalog'
import { manageProject } from './local-codex-projects'
import { desktopAction } from '../../shared/ai-vault/contracts/local-codex-actions'
import { visibleCodexState } from '../../shared/ai-vault/contracts/local-codex-history'
import { catalogActivity } from './local-codex-native-page'
import type { Call } from './local-codex-connection'
import { matchCodexWorkspaces } from '../../shared/ai-vault/local-codex-workspaces'
import { changeLayout } from './local-codex-layout'

it('uses only ready live project roots for chat details across Desktop export changes', async () => {
  const invoke = runInNewContext(`(${invokeDesktop})`, { crypto: globalThis.crypto, TextEncoder })
  const old = { removed: { name: 'Gone', rootPaths: ['/gone'] } }
  const settings = new Map<string, unknown>([['local-projects', old]])
  const active = { repo: { name: 'Repo', rootPaths: ['/repo'] } }
  const state = new Map<string, unknown>([
    ['{"key":"project-order"}', { status: 'success', data: { value: ['repo'] } }]
  ])
  const bridge = {
    runtime: { c: {} },
    queries: {
      getQueryState: ([app, method, key]: string[]) =>
        app === 'vscode' && method === 'get-global-state' ? state.get(key!) : undefined
    }
  }
  const read = async () => liveProjectLayout(settings, await invoke(bridge, 'projects', {}))
  const key = '{"key":"local-projects"}'
  expect(await read()).toBeNull()
  for (const status of ['pending', 'error']) {
    state.set(key, { status, data: { value: old } })
    expect(await read()).toBeNull()
  }
  state.set(key, { status: 'success', data: { value: active } })
  expect((await read())?.projects).toMatchObject([{ id: 'repo', root: '/repo' }])
  state.set(key, { status: 'success', data: { value: {} } })
  expect((await read())?.projects).toEqual([])
})

it('keeps projectless creation path-free and cannot replay it into a project', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-chats-'))
  try {
    const request = randomUUID()
    const action = {
      kind: 'createProjectlessChat' as const,
      request,
      text: 'hello',
      images: [],
      selection: null
    }
    expect(desktopAction.safeParse(action).success).toBe(true)
    for (const extra of [{ root }, { id: 'project' }, { revision: 'a'.repeat(64) }]) {
      expect(desktopAction.safeParse({ ...action, ...extra }).success).toBe(false)
    }
    const threadId = randomUUID()
    const invoke = runInNewContext(`(${invokeDesktop})`)
    const targets: unknown[] = []
    const assets = new Set<number>()
    const factories: Record<string, boolean> = {}
    const runtime = Object.assign(
      () => ({
        N: (input: { target: unknown; additionalUserInput: unknown[]; turnTrigger: string }) => {
          targets.push(input.target)
          return {
            kind: 'creation',
            projectlessOutputDirectory: root,
            result: {
              conversationId: threadId,
              status: 'created',
              firstTurn: {
                status:
                  input.turnTrigger === 'composer' && !input.additionalUserInput.length
                    ? 'accepted'
                    : 'unknown'
              }
            }
          }
        }
      }),
      {
        c: { ndjw: { exports: { G: {} } }, Wbxh: { exports: { M: {}, F: () => true } } },
        m: factories,
        u: (id: number) =>
          `assets/async/${id}.${[992177, 632354].includes(id) ? 'a1234' : 'undefined'}.js`,
        e: async (id: number) => {
          assets.add(id)
          if (id === 632354 && assets.has(992177)) {
            factories.A8df = true
          }
        }
      }
    )
    const call: Call = async (method, data) => {
      if (method !== 'createChat' || data.root !== undefined || data.id !== undefined) {
        throw new Error('Unexpected project')
      }
      return invoke({ runtime }, method, data)
    }
    const config = () => ({
      home: root,
      receipts: root,
      connect: async () => ({ call, close() {} })
    })
    expect(await manageProject(action, config)).toEqual({ status: 'ok', threadId })
    expect(await manageProject(action, config)).toEqual({ status: 'ok', threadId })
    expect(targets).toEqual([{ type: 'projectless' }])
    expect(await manageProject({ ...action, text: 'changed' }, config)).toEqual({ status: 'stale' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('only replaces a manually named conversation if both copies still have the expected title', async () => {
  const invoke = runInNewContext(`(${invokeDesktop})`)
  const threadId = randomUUID()
  let name = 'Edited once'
  const conversation = { title: name }
  const client = {
    sendRequest: async () => ({ thread: { name } }),
    getConversation: async () => conversation,
    setThreadTitle: async (
      id: string,
      title: string,
      options: { source: string; expectedTitle: string; requireAcknowledgement: boolean }
    ) => {
      if (
        id !== threadId ||
        options.source !== 'manual' ||
        !options.requireAcknowledgement ||
        options.expectedTitle !== name
      ) {
        return false
      }
      conversation.title = name = title
      return true
    }
  }
  const rename = () =>
    invoke({ client }, 'rename', { threadId, title: 'Edited twice', previous: 'Edited once' })
  conversation.title = 'Changed elsewhere'
  expect(await rename()).toEqual({ status: 'stale' })
  expect(name).toBe('Edited once')
  conversation.title = name
  expect(await rename()).toEqual({ status: 'ok' })
  expect(await rename()).toEqual({ status: 'stale' })
})

it('projects only unique local roots without modifying persisted ordering or archives', () => {
  const project = { id: 'one', root: 'D:/Repo', name: 'one' }
  const local = { worktreeId: 'local-id', path: 'd:\\repo\\', hostId: 'local' }
  const ssh = { ...local, hostId: 'runtime:ssh' }
  const rows = [ssh, { ...local, path: 'D:/Repo/sub', worktreeId: 'child' }]
  expect(matchCodexWorkspaces([project], rows).size).toBe(0)
  expect([...matchCodexWorkspaces([project], [...rows, local])]).toEqual([['local-id', 'one']])
  expect(matchCodexWorkspaces([project], [local, { ...local, worktreeId: 'copy' }]).size).toBe(0)
  expect(matchCodexWorkspaces([project, { ...project, id: 'copy' }], [local]).size).toBe(0)
  const list = { projects: [project], threads: [], desktop: true, skipped: 0 }
  const layout = { projects: ['one'], archived: ['saved'], groups: [] }
  expect(changeLayout(list, layout, { kind: 'workspaceView', enabled: true })).toEqual({
    ...layout,
    workspaceView: true
  })
})

it('keeps a live turn addressable while showing a pending question until it clears', () => {
  const status = { type: 'active', activeFlags: [] }
  const turn = { id: 'turn', status: 'inProgress', startedAt: 12 }
  const asking = catalogActivity(status, { ...turn, question: { id: 'q', at: 13000 } }, 12000)
  expect(visibleCodexState(asking)).toBe('waiting')
  expect(asking.lifecycle).toMatchObject({ state: 'working', turnId: 'turn' })
  expect(visibleCodexState(catalogActivity(status, turn, 12000, asking))).toBe('working')
  expect(
    visibleCodexState(
      catalogActivity(
        { ...status, activeFlags: ['waitingOnApproval'] },
        { ...turn, question: asking.question },
        12000
      )
    )
  ).toBe('permission')
})
it('binds creation to the current project revision and never repeats a lost first turn', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-create-'))
  try {
    const id = 'project',
      revision = 'a'.repeat(64)
    let launched = 0
    const call: Call = async (method, data): Promise<Record<string, unknown>> => {
      if (method === 'projects') {
        return { status: 'ok', rows: [{ id, revision, rootPaths: [root] }] }
      }
      if (method !== 'createChat' || data.root !== root) {
        throw new Error('Unexpected target')
      }
      launched++
      throw new Error('Disconnected after dispatch')
    }
    const config = () => ({
      home: root,
      receipts: root,
      connect: async () => ({ call, close() {} })
    })
    const create = {
      kind: 'createChat' as const,
      id,
      revision,
      request: randomUUID(),
      text: 'hello',
      selection: null,
      images: []
    }
    expect(desktopAction.safeParse({ ...create, root }).success).toBe(false)
    expect(await manageProject({ ...create, revision: 'b'.repeat(64) }, config)).toEqual({
      status: 'stale'
    })
    expect(await manageProject({ kind: 'addProject', name: 'existing', root }, config)).toEqual({
      status: 'ok',
      existing: true,
      projectId: id
    })
    expect(await manageProject(create, config)).toEqual({ status: 'unknown' })
    expect(await manageProject(create, config)).toEqual({ status: 'unknown' })
    expect(launched).toBe(1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
