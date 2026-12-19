import { useTranslate } from '@/i18n/use-translate'
import type { ReactNode } from 'react'
import { FileDiff, History, MessageSquarePlus, PanelRight, Plus, Search } from 'lucide-react'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { getRuntimePathBasename } from '../../../../shared/file-access/cross-platform-path'
import { useLocalCodexTools } from '../../../../shared/ai-vault/use-local-codex-tools'
import type {
  LocalCodexPage,
  LocalCodexThread
} from '../../../../shared/ai-vault/contracts/local-codex-history'
import type { Manage } from '../../../../shared/ai-vault/contracts/local-codex-actions'
import type { useLocalCodexFork } from '../../../../shared/ai-vault/use-local-codex-fork'
import { LocalCodexFiles, LocalCodexPreview } from './LocalCodexFiles'
import { LocalCodexToolResults } from './LocalCodexTools'
import { CodexTabStrip } from './LocalCodexTabs'
import type { CodexPanel } from './LocalCodexSplit'

export function CodexPanelToggle({
  panel,
  inTabs = false
}: {
  panel: CodexPanel
  inTabs?: boolean
}) {
  const t = useTranslate()
  const label = panel.open
    ? t('components.native-chat.codexSidebar.hide', 'Hide chat sidebar')
    : t('components.native-chat.codexSidebar.show', 'Show chat sidebar')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={inTabs ? 'ghost' : 'pane-title'}
          size="icon-xs"
          aria-label={label}
          aria-expanded={panel.open}
          onClick={() => panel.setOpen(!panel.open)}
        >
          <PanelRight className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

type PanelProps = {
  panel: CodexPanel
  thread: LocalCodexThread
  page: LocalCodexPage
  manage: Manage
  zh: boolean
  fork: ReturnType<typeof useLocalCodexFork>
  insert: (path: string, line: number) => void
}

function PanelSection({
  panel,
  thread,
  zh,
  manage,
  page,
  fork,
  section
}: PanelProps & { section: 'changes' | 'sideChats' }) {
  const t = useTranslate()
  const openFiles = thread.group === 'chats' ? null : undefined
  const tools = useLocalCodexTools({
    initialSection: section,
    id: thread.id,
    zh,
    manage,
    page,
    fork: fork ? { forkLatest: fork.forkLatest, openSide: fork.openSide } : undefined,
    openFiles,
    openProjectFile: panel.file,
    insert: () => {}
  })
  return (
    <>
      {tools.back && (
        <Button variant="ghost" size="sm" className="self-start" onClick={tools.back}>
          {t('components.native-chat.codexSidebar.back', 'Back')}
        </Button>
      )}
      <LocalCodexToolResults tools={tools} className="min-h-0 flex-1 p-2" />
    </>
  )
}

export function LocalCodexPanel({ children, ...props }: PanelProps & { children: ReactNode }) {
  const { panel, thread, zh, manage, fork, insert } = props
  const t = useTranslate()
  const { active } = panel
  const home = t('components.native-chat.codexSidebar.tab', 'New tab')
  const changes = t('components.native-chat.codexSidebar.changes', 'Changes')
  const sideChats = t('components.native-chat.codexSidebar.history', 'Side chat history')
  const files = thread.group !== 'chats'
  const actions = (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-2 pt-4">
      {fork && (
        <Button
          variant="secondary"
          className="h-auto flex-col items-start gap-3 p-3"
          size="sm"
          disabled={fork.pendingItemId !== null}
          onClick={() => void fork.sideChat('')}
        >
          <MessageSquarePlus />
          {t('components.native-chat.codexSidebar.create', 'New side chat')}
        </Button>
      )}
      <Button
        variant="secondary"
        className="h-auto flex-col items-start gap-3 p-3"
        size="sm"
        onClick={() => panel.show({ kind: 'changes' })}
      >
        <FileDiff />
        {changes}
      </Button>
      {fork && (
        <Button
          variant="secondary"
          className="h-auto flex-col items-start gap-3 p-3"
          size="sm"
          onClick={() => panel.show({ kind: 'sideChats' })}
        >
          <History />
          {sideChats}
        </Button>
      )}
    </div>
  )
  const rows = panel.rows.map(({ tab, ...row }) => {
    switch (tab.kind) {
      case 'file':
        return {
          ...row,
          label: getRuntimePathBasename(tab.path),
          icon: <FileTypeIcon filePath={tab.path} className="size-3.5 shrink-0" />
        }
      case 'chat':
        return {
          ...row,
          label: tab.thread.title,
          icon: <MessageSquarePlus className="size-3.5 shrink-0" />
        }
      case 'changes':
        return { ...row, label: changes, icon: <FileDiff className="size-3.5 shrink-0" /> }
      case 'sideChats':
        return { ...row, label: sideChats, icon: <History className="size-3.5 shrink-0" /> }
      case 'home':
        return { ...row, label: home, icon: <Search className="size-3.5 shrink-0" /> }
    }
  })
  return (
    <>
      <CodexTabStrip
        rows={rows}
        actions={
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={home}
                  onClick={() => panel.show({ kind: 'home' })}
                >
                  <Plus />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{home}</TooltipContent>
            </Tooltip>
            <div className="ms-auto">
              <CodexPanelToggle panel={panel} inTabs />
            </div>
          </>
        }
      />
      {active.kind === 'home' && (
        <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col justify-center overflow-auto px-5 py-6">
          {files ? (
            <LocalCodexFiles
              id={thread.id}
              project={thread.project}
              manage={manage}
              zh={zh}
              pick={panel.file}
              landing={actions}
            />
          ) : (
            actions
          )}
        </div>
      )}
      {active.kind === 'file' && files && (
        <LocalCodexPreview
          key={JSON.stringify([active.path, active.line])}
          id={thread.id}
          manage={manage}
          zh={zh}
          file={active}
          open={panel.file}
          insert={insert}
        />
      )}
      {(active.kind === 'changes' || active.kind === 'sideChats') && (
        <PanelSection key={active.kind} {...props} section={active.kind} />
      )}
      {active.kind === 'chat' && children}
    </>
  )
}
