import { Download } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { ActionSheetAction } from '../components/sheets/ActionSheetModal'
import { useMobileFileExplorerShare } from '../files/explorer/use-mobile-file-explorer-share'
import { useMobileSessionTabSwipe } from '../session/tabs/use-mobile-session-tab-swipe'
import { toWindowsHostDrivePath } from '../../../src/shared/file-links/file-uri-path'
import { codexActivePane } from '../../../src/shared/ai-vault/local-codex-active'
import { mobileFileMedia } from '../files/media/mobile-file-media'
import { classifyMobileArtifact } from '../files/preview/mobile-artifact-kind'
import { readMobileCodexHtml } from './mobile-codex-html'
import { useDetailRead } from '../../../src/shared/ai-vault/use-local-codex-detail-read'
import { useState, useEffect, useRef } from 'react'
import type {
  LocalCodexPage,
  LocalCodexThread,
  LocalCodexProject
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import {
  getRuntimePathBasename,
  isRuntimePathAbsolute,
  relativePathInsideRoot
} from '../../../src/shared/file-access/cross-platform-path'
import { useLocalCodexTools } from '../../../src/shared/ai-vault/use-local-codex-tools'
import type { DesktopAction } from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import { useBackClaim } from '../navigation/use-back-claim'
import { editMobileNativeChatDraft } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-store'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { manageDesktop, readCatalog } from './mobile-local-codex'
import { sideChatThread } from '../../../src/shared/ai-vault/use-local-codex-fork'
import { useMobileCodexFork } from './mobile-codex-fork'
import { codexTabPresentation, type CodexWorkspaceTabs } from './use-codex-workspace-tabs'
import type { FilePane } from './MobileCodexWorkspaceFiles'
export function useMobileCodexWorkspace({
  thread,
  siblings,
  scope,
  project,
  tabs,
  page,
  client,
  zh,
  canSend,
  select,
  notify
}: {
  thread: LocalCodexThread
  siblings: LocalCodexThread[]
  scope: string
  project?: LocalCodexProject
  tabs: CodexWorkspaceTabs
  page?: LocalCodexPage
  client: RpcClient
  zh: boolean
  canSend: boolean
  select: (r: LocalCodexThread) => void
  notify: (s: string) => void
}) {
  const id = thread.id
  const [view, setView] = useState<FilePane>()
  const [sheet, setSheet] = useState<'new' | 'history'>()
  const readable = !!page && !!project && canSend && page.presentation?.modelStatus !== 'restricted'
  const file = readable ? view : undefined
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const manage = (action: DesktopAction) => manageDesktop(client, action)
  const presentationFile =
    file?.kind === 'preview' && /\.pptx$/i.test(file.path)
      ? mobileFileMedia(codexActivePane(id), file.path)
      : null
  const htmlRequest = useRef<AbortController | null>(null)
  useEffect(() => () => htmlRequest.current?.abort(), [client, id, file])
  const { value: preview } = useDetailRead(
    id,
    file?.kind === 'preview' && !presentationFile ? file : undefined,
    readable
      ? async (action) => {
          if (
            action.kind !== 'preview' ||
            isRuntimePathAbsolute(action.path) ||
            classifyMobileArtifact(action.path) !== 'html'
          ) {
            return manage(action)
          }
          const controller = new AbortController()
          htmlRequest.current = controller
          const text = await readMobileCodexHtml(client, id, action.path, controller.signal)
          return { status: 'ok', path: action.path, text }
        }
      : undefined
  )
  const filePath =
    file?.kind === 'preview'
      ? (presentationFile?.relativePath ?? preview?.path ?? file.path)
      : undefined
  const download = useCodexFileDownload(scope, id, filePath, zh, notify)
  const insert = (text: string) =>
    editMobileNativeChatDraft(scope, (old) => old + (old ? ' ' : '') + text)
  const openThread = async (target: string, side = false, label?: string) => {
    const found = side
      ? sideChatThread(thread, target, zh, label)
      : (await readCatalog(client)).threads.find((row) => row.id === target)
    if (found && alive.current) {
      if (side) {
        tabs.rememberSide(found)
      } else {
        tabs.rememberFork(found.id)
      }
      select(found)
    }
    return found
  }
  const openFile = (path: string, line = 1) => {
    if (!readable || !project) {
      return
    }
    const target = toWindowsHostDrivePath(path, project.root, project.root)
    const relative = relativePathInsideRoot(project.root, target) ?? target.replaceAll('\\', '/')
    tabs.addFile(relative)
    setView({ kind: 'preview', path: relative, line })
  }
  const fork = useMobileCodexFork(
    id,
    page,
    canSend && !thread.archived && !thread.sideParent ? manage : undefined,
    openThread,
    notify,
    zh
  )
  const tools = useLocalCodexTools({
    fork,
    id,
    page,
    zh,
    manage: canSend ? manage : undefined,
    openFiles: project ? undefined : null,
    insert,
    openProjectFile: openFile
  })
  const leaveFile = () => {
    tabs.openChat(id)
    setView(undefined)
  }
  useBackClaim(
    file && !sheet && !tools.visible
      ? () => {
          leaveFile()
          return true
        }
      : null
  )
  const presentation = codexTabPresentation(thread, siblings, tabs, file, readable, setView, select)
  const swipe = useMobileSessionTabSwipe(
    presentation.entries,
    presentation.activeId,
    presentation.choose
  )
  const press = (fn: () => void) => () => {
    if (!swipe.tapIsDragEnd()) {
      fn()
    }
  }
  const active = presentation.entries.find((r) => r.tab.id === presentation.activeId)
  return {
    presentation,
    swipe,
    press,
    active,
    presentationFile,
    fileActions: { path: filePath, download, text: preview?.imageMime ? undefined : preview?.text },
    preview,
    tools,
    fork,
    file,
    sheet,
    setSheet,
    setFile: setView,
    readable,
    manage,
    openFile,
    leaveFile,
    title: file?.kind === 'preview' ? getRuntimePathBasename(file.path) : zh ? '文件' : 'Files',
    insertFile: (path: string) => {
      insert('@' + (path.includes(' ') ? JSON.stringify(path) : path) + ' ')
      leaveFile()
    }
  }
}

function useCodexFileDownload(
  scope: string,
  id: string,
  path: string | undefined,
  zh: boolean,
  notify: (message: string) => void
): ActionSheetAction | undefined {
  const t = useMobileTranslation()
  const sharing = useMobileFileExplorerShare(
    JSON.stringify([scope, id, path]),
    codexActivePane(id),
    notify
  )
  if (
    !path ||
    isRuntimePathAbsolute(path) ||
    path.split('/').some((part) => !part || part.startsWith('.') || part.includes(':'))
  ) {
    return undefined
  }
  const available = !!sharing && (sharing.supports?.(path) ?? true)
  const loading = sharing?.sharing === path
  return {
    id: 'share',
    icon: Download,
    label: zh ? '下载' : 'Download',
    loading,
    disabled: !available || loading,
    hint: available
      ? undefined
      : t(
          'files.fileExplorerRowActions.shareNeedsApp',
          'This version of Orca Mobile cannot share this file'
        ),
    closeBeforePress: true,
    onPress: () => {
      if (available && !loading) {
        sharing.share({ name: getRuntimePathBasename(path), relativePath: path }, () => {})
      }
    }
  }
}
