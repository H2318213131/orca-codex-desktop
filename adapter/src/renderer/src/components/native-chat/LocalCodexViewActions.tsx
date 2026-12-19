import { useTranslate } from '@/i18n/use-translate'
import { LocalCodexTools } from './LocalCodexTools'
import { useDocumentDarkTheme } from '@/hooks/theme/use-document-dark-theme'
import type {
  LocalCodexPage,
  LocalCodexHistoryApi,
  LocalCodexThread
} from '../../../../shared/ai-vault/contracts/local-codex-history'
import type { useLocalCodexCompact } from '../../../../shared/ai-vault/use-local-codex-compact'
import type { LocalTools } from '../../../../shared/ai-vault/use-local-codex-tools'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Pencil,
  Minimize2,
  ArrowLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  RefreshCw,
  Search
} from 'lucide-react'
export function LocalCodexViewActions({
  zh,
  expanded,
  setExpanded,
  openFind,
  refresh
}: {
  zh: boolean
  expanded: boolean
  setExpanded: React.Dispatch<React.SetStateAction<boolean>>
  openFind?: (() => void) | null
  refresh: () => void
}) {
  const reloadLabel = zh ? '刷新会话' : 'Refresh conversation'
  const find = zh ? '查找' : 'Find'
  const expandLabel = expanded
    ? zh
      ? '折叠工具调用'
      : 'Collapse tools'
    : zh
      ? '展开工具调用'
      : 'Expand tools'
  return (
    <>
      {' '}
      {openFind && (
        <Button
          size="icon-xs"
          variant="pane-title"
          title={find}
          aria-label={find}
          onClick={() => openFind?.()}
        >
          <Search size={13} />
        </Button>
      )}
      <Button
        size="icon-xs"
        variant="pane-title"
        title={expandLabel}
        aria-label={expandLabel}
        aria-pressed={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        {expanded ? <ChevronsDownUp size={13} /> : <ChevronsUpDown size={13} />}
      </Button>
      <Button
        size="icon-xs"
        variant="pane-title"
        title={reloadLabel}
        aria-label={reloadLabel}
        onClick={refresh}
      >
        <RefreshCw size={13} />
      </Button>
    </>
  )
}

export function LocalCodexTitleBar({
  back,
  close,
  title,
  thread,
  api,
  zh,
  writable,
  page,
  tools,
  compression,
  colorScheme,
  rename,
  children
}: {
  back: string
  close: () => void
  title: string
  thread: LocalCodexThread
  api: LocalCodexHistoryApi
  zh: boolean
  writable: boolean
  page?: LocalCodexPage
  tools: LocalTools
  compression: ReturnType<typeof useLocalCodexCompact>
  colorScheme?: string
  rename: () => void
  children: React.ReactNode
}) {
  const { compact, compactLabel, compacting } = compression
  const t = useTranslate()
  const renameLabel = t('components.native-chat.codexSidebar.rename', 'Rename chat')
  const draft = thread.draftTarget
  const dark = useDocumentDarkTheme()
  return (
    <header
      className="pane-title-bar z-20 flex shrink-0 items-center gap-1 bg-chat-canvas px-2 overflow-x-auto scrollbar-none"
      data-active-pane=""
      data-pane-title-surface={
        colorScheme === 'light' ? 'light' : colorScheme === 'dark' || dark ? 'dark' : 'light'
      }
      style={{
        position: 'relative',
        height: 'var(--orca-pane-title-height, 30px)',
        color: 'var(--chat-foreground)'
      }}
    >
      <Button size="icon-xs" variant="pane-title" title={back} aria-label={back} onClick={close}>
        <ArrowLeft size={13} />
      </Button>
      <div className="min-w-0 flex-1 truncate text-sm font-medium" title={title}>
        {title}
      </div>
      {!draft && writable && api.manage && (
        <LocalCodexTools turn={page?.latestTurnId} tools={tools} zh={zh} id={thread.id} api={api} />
      )}
      {!writable && (
        <span className="shrink-0 text-xs text-muted-foreground">
          {t('components.native-chat.codexSidebar.readonly', 'Read only')}
        </span>
      )}
      {!draft && api.manage && writable && (
        <>
          <Button
            size="icon-xs"
            variant="pane-title"
            aria-label={renameLabel}
            title={renameLabel}
            onClick={rename}
          >
            <Pencil size={13} />
          </Button>
          <Button
            size="icon-xs"
            variant="pane-title"
            aria-label={compactLabel}
            title={compactLabel}
            disabled={
              !page?.latestTurnId ||
              compression.compacted ||
              compacting ||
              page.activity.lifecycle?.state === 'working'
            }
            onClick={() => void compact().catch((e) => toast.error(e.message))}
          >
            <Minimize2 size={13} />
          </Button>
          {compacting && (
            <span role="status" className="text-xs">
              {compactLabel}
            </span>
          )}
        </>
      )}
      {children}
    </header>
  )
}
