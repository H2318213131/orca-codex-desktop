import { expect, it } from 'vitest'
import { parseSshActiveKey } from '../../../../shared/worktree/ssh-active-workspace'
import { sshActiveWorkspace } from './mobile-ssh-active-worktrees'

it('keeps the real workspace and pane scoped to their SSH host across a Home route', () => {
  const host = {
    hostId: 'runtime:lab',
    label: 'Lab',
    managedOverSsh: true,
    health: 'available',
    relay: 'ready'
  } as const
  const agent = {
    paneKey: 'agent:1|A',
    state: 'waiting',
    agentType: 'claude',
    interrupted: false,
    stateStartedAt: 1,
    updatedAt: 2
  }
  const row = {
    hostId: host.hostId,
    worktreeId: 'repo::/work/测试 | A',
    displayName: 'Work',
    isArchived: false,
    agents: [agent]
  }
  const group = sshActiveWorkspace(host, row)!
  expect(parseSshActiveKey(decodeURIComponent(encodeURIComponent(group.worktreeId)))).toEqual({
    hostId: host.hostId,
    id: row.worktreeId
  })
  expect(parseSshActiveKey(group.agents[0]!.paneKey)).toEqual({
    hostId: host.hostId,
    id: agent.paneKey
  })
  expect(group.status).toBe('permission')
  expect(sshActiveWorkspace({ ...host, hostId: 'runtime:twin' }, row)).toBeNull()
  expect(sshActiveWorkspace(host, { ...row, agents: [{ ...agent, state: 'done' }] })).toBeNull()
  expect(sshActiveWorkspace(host, { ...row, isArchived: true })).toBeNull()
})
