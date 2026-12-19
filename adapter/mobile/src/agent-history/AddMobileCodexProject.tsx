import { useState } from 'react'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextInputSheetContent } from '../components/sheets/TextInputModal'
import { HostFolderBrowserPage, type HostFolder } from '../host-folders/HostFolderBrowserPage'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { actionError } from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import { manageDesktop } from './mobile-local-codex'
export function AddMobileCodexProject({
  client,
  zh,
  onClose,
  added
}: {
  client: RpcClient
  zh: boolean
  onClose: () => void
  added: (id: string) => void
}) {
  const [folder, setFolder] = useState<HostFolder>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function close() {
    if (!busy) {
      onClose()
    }
  }
  async function save(text: string) {
    if (!folder || busy) {
      return
    }
    setBusy(true)
    const result = await manageDesktop(client, {
      kind: 'addProject',
      root: folder.path,
      name: text
    }).catch(() => ({ status: 'unknown' as const, projectId: undefined }))
    setBusy(false)
    if (result.status !== 'ok' || !result.projectId) {
      setError(actionError(result.status, zh))
      return
    }
    added(result.projectId)
    close()
  }
  return (
    <BottomDrawer
      visible
      onClose={close}
      fillAvailable={!folder}
      contentScrollable={!!folder}
      dragContentToDismiss={false}
    >
      {folder ? (
        <TextInputSheetContent
          title={zh ? '项目名称' : 'Project name'}
          subtitle={folder.path}
          message={
            zh
              ? '如有目录确认提示，请在电脑的 Codex Desktop 中处理。'
              : 'Confirm the folder in Codex Desktop if prompted.'
          }
          value={name}
          onChangeText={setName}
          submitBlocked={!name.trim() || name.trim().length > 128}
          busy={busy}
          error={error}
          onCancel={() => {
            if (!busy) {
              setFolder(undefined)
              setError('')
            }
          }}
          onSubmit={(text) => void save(text)}
        />
      ) : (
        <HostFolderBrowserPage
          client={client}
          hostLabel="Codex Desktop"
          onBack={close}
          onPick={(value) => {
            setFolder(value)
            setName(value.baseName)
          }}
        />
      )}
    </BottomDrawer>
  )
}
