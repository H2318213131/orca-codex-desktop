import { CodexRowActions } from './CodexRowActions'
import { CodexAgentLine } from './CodexAgentLine'
import { codexAgentTitle } from '../../../../../../shared/ai-vault/local-codex-active'
import { pinLabel } from '../../../../../../shared/ai-vault/contracts/local-codex-actions'
import { CodexRecentMenu } from './CodexRecentMenu'
import { workspaceBands } from '../../../../../../shared/ai-vault/local-codex-placement'
import { useTranslate } from '@/i18n/use-translate'
import { chatDraft } from '../../../../../../shared/ai-vault/local-codex-draft'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem
} from '@/components/ui/context-menu'
import { Fragment, useRef } from 'react'
import { useCodexGroupOrder } from './use-codex-group-order'
import { ActivityLabel } from '@/components/native-chat/local-codex-sync'
import {
  Pencil,
  Plus,
  FolderMinus,
  ChevronRight,
  GitBranch,
  History,
  Folder,
  MessagesSquare,
  PinOff,
  Pin
} from 'lucide-react'
import { groupLocalCodexThreads } from '../../../../../../shared/ai-vault/contracts/local-codex-history'
import type {
  LocalCodexChange,
  LocalCodexList,
  LocalCodexThread
} from '../../../../../../shared/ai-vault/contracts/local-codex-history'

export function LocalCodexGroups({
  recentFrom,
  hostPath,
  attached,
  native,
  list,
  rows,
  grouped,
  locale,
  select,
  searching,
  selectedId,
  unread,
  rename,
  pin,
  pinning,
  removeProject,
  createChat,
  reveal,
  change,
  compact = false
}: {
  list: LocalCodexList
  recentFrom?: LocalCodexList
  rows: LocalCodexThread[]
  grouped: boolean
  locale: string
  select: (row: LocalCodexThread) => void
  searching: boolean
  createChat?: boolean
  reveal?: { id: string }
  removeProject?: (project: LocalCodexList['projects'][number]) => void
  rename?: (row: LocalCodexThread) => void
  pin?: (row: LocalCodexThread) => void
  pinning?: string
  unread?: ReadonlySet<string>
  selectedId?: string
  change?: (change: LocalCodexChange) => void
  compact?: boolean
  native?: boolean
  attached?: boolean
  hostPath?: string
}) {
  const zh = locale.startsWith('zh')
  const t = useTranslate()
  const unreadLabel = t('bots.chats.unread', 'Unread')
  const renameLabel = zh ? '重命名会话' : 'Rename chat'
  const labels = {
    pinned: zh ? '置顶' : 'Pinned',
    chats: zh ? '聊天' : 'Chats',
    other: zh ? '其他本地会话' : 'Other local conversations',
    recent: t('components.native-chat.composer.recent', 'Recent')
  }
  const names = new Map((recentFrom ?? list).projects.map((p) => [p.id, p.name]))
  const groups = groupLocalCodexThreads(list, rows, grouped, recentFrom)
  const revealed = useRef<{ id: string } | undefined>(undefined)
  const sortable = useCodexGroupOrder(grouped, change)
  function title(key: string) {
    if (key === 'chats' || key === 'pinned' || key === 'recent' || key === 'other') {
      return labels[key]
    }
    return names.get(key) ?? key
  }
  return (
    <>
      {Array.from(groups, ([key, items]) => {
        const chats = key === 'chats' && createChat && !attached
        if (!items.length && key !== 'recent' && (searching || (!names.has(key) && !chats))) {
          return null
        }
        const project = list.projects.find((p) => p.id === key)
        const byWorkspace = !!native && !searching && key !== 'recent'
        const target = chats ? 'chats' : project?.revision && project.root ? project : undefined
        const createLabel = zh ? (chats ? '新建聊天' : '新建会话') : 'New chat'
        const remove =
          project?.revision && !project.merged && removeProject
            ? () => removeProject(project)
            : undefined
        const removeLabel = zh ? '移除项目' : 'Remove project'
        const root = hostPath ?? project?.root
        const content = workspaceBands(items, byWorkspace, root).map((band) => {
          const ids = band.items.map((row) => row.id)
          const lines = band.items.map((row) => (
            <div
              key={row.id}
              className="group/chat flex items-center"
              {...(key === 'recent' ? {} : sortable('thread', row.id, key, ids))}
            >
              <ContextMenu>
                <ContextMenuTrigger asChild disabled={!rename || !!row.access}>
                  {native && !row.access ? (
                    <div
                      className="min-w-0 flex-1 pl-2"
                      role="button"
                      tabIndex={0}
                      aria-label={codexAgentTitle(row)}
                      aria-current={selectedId === row.id || undefined}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          e.stopPropagation()
                          select(row)
                        }
                      }}
                    >
                      <CodexAgentLine
                        row={row}
                        projectLabel={
                          key === 'recent' || key === 'pinned'
                            ? title(row.group ?? 'other')
                            : undefined
                        }
                        current={row.id === selectedId}
                        unread={!!unread?.has(row.id)}
                        select={select}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-current={selectedId === row.id ? true : undefined}
                      disabled={!!row.access}
                      title={codexAgentTitle(row)}
                      onClick={() => select(row)}
                      className="flex min-w-0 flex-1 items-center gap-3 rounded py-2 pr-2 pl-6 text-left aria-[current=true]:bg-accent enabled:hover:bg-accent disabled:cursor-default"
                    >
                      <span className="min-w-0 flex-1">
                        <span
                          className={
                            unread?.has(row.id) ? 'block truncate font-semibold' : 'block truncate'
                          }
                        >
                          {codexAgentTitle(row)}
                        </span>
                        {(!grouped || row.pinned || key === 'recent') && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {row.group ? title(row.group) : row.project}
                          </span>
                        )}
                      </span>
                      {!row.access && (
                        <span
                          className={
                            unread?.has(row.id)
                              ? 'inline-flex shrink-0 items-center gap-1.5'
                              : 'contents'
                          }
                        >
                          {unread?.has(row.id) && (
                            <span
                              className="size-2 shrink-0 rounded-full bg-unread"
                              role="img"
                              aria-label={unreadLabel}
                              title={unreadLabel}
                            />
                          )}
                          <span
                            className={
                              rename || change
                                ? 'contents group-hover/chat:hidden group-has-focus-visible/chat:hidden'
                                : 'contents'
                            }
                          >
                            <ActivityLabel activity={row.activity} compact />
                          </span>
                        </span>
                      )}
                      <span className="shrink-0 text-xs text-muted-foreground empty:hidden">
                        {row.access === 'restricted'
                          ? zh
                            ? compact
                              ? '仅标题'
                              : '仅标题 · 账号受限'
                            : 'Title only · Restricted'
                          : row.access === 'unavailable'
                            ? zh
                              ? compact
                                ? '不可用'
                                : '正文不可用'
                              : 'Unavailable'
                            : compact
                              ? null
                              : new Date(row.updated).toLocaleString(locale)}
                      </span>
                    </button>
                  )}
                </ContextMenuTrigger>
                {rename && !row.access && (
                  <ContextMenuContent>
                    {pin && (
                      <ContextMenuItem disabled={!!pinning} onSelect={() => pin(row)}>
                        {row.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                        {pinLabel(row.pinned, zh)}
                      </ContextMenuItem>
                    )}
                    <ContextMenuItem onSelect={() => rename(row)}>
                      <Pencil size={14} />
                      {renameLabel}
                    </ContextMenuItem>
                  </ContextMenuContent>
                )}
              </ContextMenu>
              <CodexRowActions {...{ row, zh, pin, pinning, rename, renameLabel, change }} />
            </div>
          ))
          const BandIcon =
            band.kind === 'history' ? History : band.kind === 'git' ? GitBranch : Folder
          return band.label ? (
            <details key={band.key} open className="ml-2 group/checkout">
              <summary
                className="flex cursor-pointer list-none items-center gap-1.5 rounded px-1 py-1.5 text-muted-foreground hover:bg-sidebar-accent"
                title={band.items[0]?.workspace?.path}
              >
                <ChevronRight className="size-3 shrink-0 group-open/checkout:rotate-90" />
                <BandIcon className="size-3.5 shrink-0" />
                <span className="truncate">{band.label}</span>
                <span className="tabular-nums">{band.items.length}</span>
              </summary>
              {lines}
            </details>
          ) : (
            lines
          )
        })
        if (attached) {
          return <Fragment key={key}>{content}</Fragment>
        }
        return (
          <details
            ref={(node) => {
              if (node && reveal?.id === key && revealed.current !== reveal) {
                revealed.current = reveal
                node.open = true
                node.scrollIntoView({ block: 'nearest' })
              }
            }}
            key={key}
            open={attached || !compact || searching || key === 'pinned' || key === 'recent'}
            className={compact ? 'group/project text-xs' : 'mb-2'}
          >
            <ContextMenu>
              <ContextMenuTrigger asChild disabled={!remove}>
                <summary
                  {...sortable(
                    'project',
                    key,
                    '',
                    list.projects.map((p) => p.id)
                  )}
                  className={
                    compact
                      ? 'flex cursor-pointer list-none items-center gap-1.5 rounded px-1 py-1.5 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                      : 'cursor-pointer rounded px-2 py-1.5 font-medium hover:bg-accent'
                  }
                  title={list.projects.find((p) => p.id === key)?.root}
                >
                  {compact && (
                    <>
                      <ChevronRight className="size-3 shrink-0 group-open/project:rotate-90" />
                      {key === 'pinned' ? (
                        <Pin className="size-3.5 shrink-0" />
                      ) : key === 'recent' ? (
                        <History className="size-3.5 shrink-0" />
                      ) : names.has(key) ? (
                        <Folder className="size-3.5 shrink-0" />
                      ) : (
                        <MessagesSquare className="size-3.5 shrink-0" />
                      )}
                    </>
                  )}
                  <span className="truncate">{title(key)}</span>
                  {items.some((r) => unread?.has(r.id)) && (
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-primary"
                      title={zh ? '有未读动态' : 'Unread activity'}
                    />
                  )}{' '}
                  <span className="mr-auto ml-1 shrink-0 text-xs tabular-nums text-muted-foreground">
                    {items.length}
                  </span>
                  {key === 'recent' && recentFrom && change && (
                    <CodexRecentMenu
                      zh={zh}
                      range={recentFrom.recentRange}
                      choose={(range) => change({ kind: 'recentRange', range })}
                    />
                  )}
                  {createChat && target && (
                    <button
                      type="button"
                      title={createLabel}
                      aria-label={createLabel}
                      className="shrink-0 rounded p-1 hover:bg-sidebar-accent"
                      onClick={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        const details = event.currentTarget.closest('details')
                        if (details) {
                          details.open = true
                        }
                        select(chatDraft(target, zh))
                      }}
                    >
                      <Plus size={14} />
                    </button>
                  )}
                  {remove && (
                    <button
                      type="button"
                      title={removeLabel}
                      aria-label={removeLabel}
                      className="shrink-0 rounded p-1 opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover/project:opacity-100"
                      onClick={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        remove()
                      }}
                    >
                      <FolderMinus size={14} />
                    </button>
                  )}
                </summary>
              </ContextMenuTrigger>
              {remove && (
                <ContextMenuContent>
                  <ContextMenuItem onSelect={remove}>
                    <FolderMinus size={14} />
                    {removeLabel}
                  </ContextMenuItem>
                </ContextMenuContent>
              )}
            </ContextMenu>
            {content}
          </details>
        )
      })}
    </>
  )
}
