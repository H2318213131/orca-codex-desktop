import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { createOrchestrationRpcHarness } from '../rpc/methods/orchestration/rpc-test-harness'
import { RpcDispatcher } from '../rpc/dispatcher'
import { ORCHESTRATION_METHODS } from '../rpc/methods/orchestration/orchestration'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../shared/orchestration/orchestration-runtime-capabilities'
import { AGENT_CONVERSATION_METHODS } from '../rpc/methods/agent-conversations/agent-conversation-methods'
import { codexCollaboration } from '../../ai-vault/local-codex-collaboration'
import { createRootDispatch } from '../orchestration/db/root-dispatch-test-fixture'
import { refreshDesktopMail } from '../../ai-vault/local-codex-mail'
import { localCodexHistory } from '../../ai-vault/local-codex-reader'
import type { Call } from '../../ai-vault/local-codex-connection'
import { desktopAgent } from './desktop-codex-agent'
import { mailboxLayoutStore } from '../orchestration/mailbox/terminal-pointer/orchestration-mailbox-layout-store.test-fixture'

const fixture = vi.hoisted(() => ({ home: '', call: vi.fn<Call>() }))
vi.mock('../../ai-vault/local-codex-verified', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  settings: () => ({
    home: fixture.home,
    receipts: fixture.home,
    connect: async () => ({ close() {}, call: fixture.call })
  })
}))
vi.mock('../../ai-vault/local-codex-layout', () => ({ isCodexArchived: async () => false }))

it('binds CLI receipts to the exact Desktop turn and fences a revoked chat even after re-enabling it', async () => {
  const h = createOrchestrationRpcHarness()
  const home = await mkdtemp(join(tmpdir(), 'orca-desktop-agent-'))
  fixture.home = home
  const id = randomUUID()
  const requestId = randomUUID()
  let turn = randomUUID()
  let writes = 0
  let running = false
  let queued: unknown
  try {
    await mkdir(join(home, 'sqlite'))
    const db = new DatabaseSync(join(home, 'sqlite', 'codex.db'))
    db.exec(
      'CREATE TABLE local_thread_catalog(host_id TEXT,thread_id TEXT,display_title TEXT,cwd TEXT,project_id TEXT,source_recency_at REAL,source_created_at REAL,missing_candidate INTEGER)'
    )
    db.prepare("INSERT INTO local_thread_catalog VALUES ('local',?,'fixture',?,NULL,0,0,0)").run(
      id,
      home
    )
    db.close()
    fixture.call.mockImplementation(async (method, params) => {
      const thread = {
        id,
        cwd: home,
        status: { type: running ? 'active' : 'idle', activeFlags: [] }
      }
      if (method === 'thread/list') {
        return { data: [thread] }
      }
      if (method === 'thread/read') {
        return { thread }
      }
      if (method === 'thread/turns/list') {
        return { data: [{ id: turn, status: running ? 'inProgress' : 'completed' }] }
      }
      if (method === 'activeCommand') {
        return { active: params.commandId === 'fixture-call' && params.turnId === turn }
      }
      if (method === 'thread/items/list') {
        return {
          data: [
            {
              turnId: turn,
              item: { id: 'assistant', type: 'agentMessage', text: 'fixture reply' }
            },
            {
              turnId: turn,
              item: {
                id: 'user',
                type: 'userMessage',
                clientId: queued,
                content: [{ type: 'text', text: 'input' }]
              }
            }
          ]
        }
      }
      if (method === 'thread/queue/add') {
        queued = params.clientUserMessageId
        return { queuedSubmission: { ...params, id: randomUUID() } }
      }
      if (method === 'turn/start') {
        writes++
        turn = randomUUID()
        return { turn: { id: turn } }
      }
      throw new Error('unexpected method')
    })
    const session = await codexCollaboration.set(id, true)
    if (!session) {
      throw new Error('not registered')
    }
    const { runtime, db: mail } = h.setup(false, mailboxLayoutStore())
    vi.spyOn(runtime.bots, 'list').mockReturnValue([])
    vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
      worktrees: [],
      totalCount: 0,
      truncated: false
    })
    vi.stubEnv('ORCA_LOCAL_CODEX_CATALOG_READ', '1')
    const dispatcher = new RpcDispatcher({
      runtime,
      methods: [...AGENT_CONVERSATION_METHODS, ...ORCHESTRATION_METHODS]
    })
    const call = (method: string, params: unknown, extra = {}) =>
      dispatcher.dispatch(
        { id: randomUUID(), authToken: 'test-token', method, params, ...extra },
        { caller: { kind: 'local-cli' } }
      )
    expect(
      desktopAgent({ runtime, caller: { kind: 'paired-device', deviceId: 'fixture' } }, session)
    ).toBeUndefined()
    expect(
      desktopAgent(
        { runtime, caller: { kind: 'local-cli' }, callerScope: { kind: 'mobile' } },
        session
      )
    ).toBeUndefined()
    expect(await call('agent.list', {})).toMatchObject({
      ok: true,
      result: { agents: [{ orcaSessionId: session, kind: 'chat', lastAssistantMessage: null }] }
    })
    expect(await call('agent.show', { id: session })).toMatchObject({
      ok: true,
      result: { orcaSessionId: session, kind: 'chat' }
    })
    expect(await call('agent.read', { id: session, limit: 1 })).toMatchObject({
      ok: true,
      result: { entries: [{ role: 'assistant', text: 'fixture reply' }], limited: true }
    })
    vi.spyOn(localCodexHistory(), 'read').mockImplementation(async () => ({
      messages: [],
      partial: false,
      older: null,
      revision: 'r',
      latestTurnId: turn,
      activity: { state: running ? ('working' as const) : ('done' as const) },
      deliveries: {}
    }))
    const send = () =>
      call('agent.send', { id: session, text: 'fixture' }, { orchestrationRequestId: requestId })
    const wait = () => call('agent.wait', { requestId, timeoutMs: 50 })
    expect(await send()).toMatchObject({ ok: true, result: { status: 'accepted' } })
    expect(await send()).toMatchObject({ ok: true, result: { status: 'accepted' } })
    expect(writes).toBe(1)
    expect(await wait()).toMatchObject({
      ok: true,
      result: { status: 'done', outcome: 'success', turn: 'own' }
    })
    turn = randomUUID()
    expect(await wait()).toMatchObject({ ok: true, result: { status: 'unproven' } })
    running = true
    const queueId = randomUUID()
    expect(
      await call('agent.send', { id: session, text: 'queue' }, { orchestrationRequestId: queueId })
    ).toMatchObject({ ok: true, result: { receipt: { delivery: 'admitted_queued' } } })
    running = false
    turn = randomUUID()
    expect(await call('agent.wait', { requestId: queueId, timeoutMs: 50 })).toMatchObject({
      ok: true,
      result: { status: 'done', outcome: 'success' }
    })
    const coordinate = (method: string, params = {}, commandId = 'fixture-call') =>
      call(`orchestration.${method}`, params, {
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: randomUUID(),
        compatibilityInvocationId: randomUUID(),
        orchestrationCompatibilityEvidence: {
          agentSessionId: 'desktop-codex-current',
          desktopCommand: { threadId: id, commandId }
        }
      })
    expect(await coordinate('runCurrent')).toMatchObject({ ok: false })
    running = true
    expect(await coordinate('runCreate', { objective: 'fixture' }, 'not-this-call')).toMatchObject({
      ok: false
    })
    expect(await coordinate('runCreate', { objective: 'fixture', from: 'other' })).toMatchObject({
      ok: false
    })
    expect(await coordinate('runCurrent')).toMatchObject({ ok: true, result: { run: null } })
    expect(codexCollaboration.wake(id, session)).toBe(false)
    codexCollaboration.wake(id, session, true)
    expect(await coordinate('runCreate', { objective: 'fixture' })).toMatchObject({
      ok: true,
      result: { run: { objective: 'fixture' } }
    })
    expect(await coordinate('runCurrent')).toMatchObject({
      ok: true,
      result: { run: { objective: 'fixture' } }
    })
    expect(await coordinate('workerStart', { agent: 'codex', spec: 'refuse' })).toMatchObject({
      ok: false,
      error: { code: 'invalid_argument' }
    })
    expect(await coordinate('taskCreate', { spec: 'fixture task' })).toMatchObject({ ok: true })
    const run = mail.listRuns().runs.find((r) => r.objective === 'fixture')!
    expect(run.coordinator_orca_session_id).toBe(session)
    const mailbox = `run:${run.id}`
    const task = mail.listTasks({ runId: run.id })[0]!
    const pane = `tab_worker:${randomUUID()}`
    const dispatch = createRootDispatch(mail, task.id, 'term_worker', pane)
    const report = mail.insertMessage({
      runId: run.id,
      from: 'term_worker',
      to: mailbox,
      type: 'worker_done',
      subject: 'fixture report',
      senderPaneKey: pane,
      payload: JSON.stringify({
        taskId: task.id,
        dispatchId: dispatch.id,
        outcome: 'succeeded',
        filesModified: []
      }),
      body: 'report ready'
    })
    runtime.notifyMessageArrived(mailbox, 'worker_done')
    const settle = () =>
      runtime['orchestrationStructuredMailboxPointerDelivery'].afterPass(mailbox, async () => {})
    await settle()
    expect(writes).toBe(1)
    expect(mail.getMessageById(report.id)?.read).toBeFalsy()
    running = false
    refreshDesktopMail({
      threads: [
        {
          id,
          project: home,
          title: 'test',
          group: 'chats',
          updated: 0,
          archived: false,
          activity: { state: 'done' }
        }
      ],
      projects: [],
      desktop: true,
      skipped: 0
    })
    await settle()
    expect(writes).toBe(2)
    expect(mail.getTask(task.id)?.status).toBe('completed')
    expect(mail.getMessageById(report.id)?.read).toBeTruthy()
    const long = mail.insertMessage({
      runId: run.id,
      from: 'term_worker',
      to: mailbox,
      type: 'merge_ready',
      subject: 'long',
      body: 'x'.repeat(132000)
    })
    runtime.notifyMessageArrived(mailbox, 'merge_ready')
    await settle()
    expect(writes).toBe(3)
    expect(mail.getMessageById(long.id)?.read).toBeFalsy()
    running = true
    expect(await coordinate('check', { run: run.id })).toMatchObject({ ok: true })
    expect(mail.getMessageById(long.id)?.read).toBeTruthy()
    codexCollaboration.wake(id, session, false)
    running = false
    const pending = mail.insertMessage({
      runId: run.id,
      from: 'term_worker',
      to: mailbox,
      type: 'question',
      subject: 'pending'
    })
    runtime.notifyMessageArrived(mailbox, 'question')
    await settle()
    expect(writes).toBe(3)
    expect(mail.getMessageById(pending.id)?.read).toBeFalsy()
    running = true
    codexCollaboration.revoke(id)
    expect(await coordinate('runCurrent')).toMatchObject({ ok: false })
    await codexCollaboration.set(id, true)
    expect(() => codexCollaboration.wake(id, session, true)).toThrow()
    expect(await coordinate('runUse', { id: run.id })).toMatchObject({ ok: false })
    expect(await coordinate('runCurrent')).toMatchObject({ ok: true, result: { run: null } })
    expect(await wait()).toMatchObject({ ok: true, result: { status: 'fenced' } })
  } finally {
    codexCollaboration.revoke(id)
    h.cleanup()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    await rm(home, { recursive: true, force: true })
  }
})
