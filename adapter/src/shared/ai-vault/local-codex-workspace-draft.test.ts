import { expect, it } from 'vitest'
import { workspaceDraft } from './local-codex-workspace-draft'
import type { LocalCodexList, LocalCodexProject } from './contracts/local-codex-history'

const project = { id: 'origin', name: 'app', root: 'D:/work/app', revision: 'one' }
const branch = { id: 'feature', name: 'app', root: 'C:/worktrees/fix/app', revision: 'two' }
const snapshot = (projects: LocalCodexProject[]): LocalCodexList => ({
  projects,
  desktop: true,
  skipped: 0,
  threads: []
})
const refused = async () => {
  throw new Error('Unexpected registration')
}

it('uses the exact checkout even when two projects share a name', async () => {
  const draft = await workspaceDraft(
    'c:\\worktrees\\fix\\APP\\',
    false,
    async () => snapshot([project, branch]),
    refused
  )
  expect(draft.id).toBe('draft:feature')
  expect(draft.draftTarget).toEqual(branch)
})
it('requires the registered id and directory to agree after adding a checkout', async () => {
  let catalog = snapshot([project])
  await expect(
    workspaceDraft(
      branch.root,
      false,
      async () => catalog,
      async () => {
        catalog = snapshot([project, branch])
        return { status: 'ok', projectId: project.id }
      }
    )
  ).rejects.toThrow('Workspace not confirmed')
})
it('never resolves a directory collision by picking the first or a stale project', async () => {
  for (const projects of [
    [project, { ...project, id: 'alias' }],
    [{ ...project, revision: undefined }]
  ]) {
    await expect(
      workspaceDraft(project.root, false, async () => snapshot(projects), refused)
    ).rejects.toThrow('Ambiguous or stale')
  }
})
it('rejects drive roots, remote paths and traversal before looking up projects', async () => {
  for (const root of ['D:/', '//server/share', 'D:/work/../app', '/root/app', 'C:app']) {
    await expect(workspaceDraft(root, false, refused, refused)).rejects.toThrow(
      'Invalid workspace directory'
    )
  }
})
