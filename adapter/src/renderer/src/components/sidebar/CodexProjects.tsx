import { CodexProjectsSection } from './CodexProjectsSection'
import { SkydiveDialog } from './SkydiveDialog'
import { codexAgentTitle } from '../../../../shared/ai-vault/local-codex-active'
import { AddCodexProject } from './AddCodexProject'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription
} from '@/components/ui/dialog'
import {
  actionError,
  changePin,
  type Editor
} from '../../../../shared/ai-vault/contracts/local-codex-actions'
import { toast } from 'sonner'
import { LocalCodexEditor } from '../native-chat/LocalCodexEditor'
import { useLocalCodexList } from '../native-chat/local-codex-sync'
import { useState } from 'react'
import { Search, RefreshCw, Archive, PanelsTopLeft, ListTree } from 'lucide-react'
import { useCodexCatalog } from '../native-chat/local-codex-agents'
import { SidebarSectionHeader } from './SidebarSectionHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useIntlLocale } from '@/i18n/use-translate'
import { useLocalCodexSelection } from '../native-chat/local-codex-selection'
import { LocalCodexGroups } from '../right-sidebar/ai-vault/panel/LocalCodexGroups'

import type {
  LocalCodexProject,
  LocalCodexHistoryApi
} from '../../../../shared/ai-vault/contracts/local-codex-history'

export default function CodexProjects({
  api,
  attachedId
}: {
  api: LocalCodexHistoryApi
  attachedId?: string
}) {
  const locale = useIntlLocale()
  const zh = locale.startsWith('zh')
  const [editor, setEditor] = useState<Editor>()
  const requested = useCodexCatalog((s) => (!attachedId ? s.removeRequested : undefined))
  const removing = useCodexCatalog((s) =>
    requested ? s.list?.projects.find((p) => p.id === requested) : undefined
  )
  const setRemoving = (project?: LocalCodexProject) =>
    useCodexCatalog.setState({ removeRequested: project?.id })
  const [busy, setBusy] = useState(false)
  const [pinning, setPinning] = useState<string>()
  const [removeError, setRemoveError] = useState('')
  const removeLabel = zh ? '移除项目' : 'Remove project'
  async function remove() {
    if (!removing?.revision || !api.manage || busy) {
      return
    }
    setBusy(true)
    const result = await api
      .manage({ kind: 'removeProject', id: removing.id, revision: removing.revision })
      .catch(() => ({ status: 'unknown' as const }))
    setBusy(false)
    if (result.status === 'ok') {
      setRemoving(undefined)
      refresh((v) => v + 1)
    } else {
      setRemoveError(actionError(result.status, zh))
    }
  }
  const [reveal, setReveal] = useState<{ id: string }>()
  const [expanded, setExpanded] = useState(true)
  const [revision, refresh] = useState(0)
  const { list: catalog, failed } = useLocalCodexList(expanded, revision)
  const placements = useCodexCatalog((s) => s.placements)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [archived, setArchived] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const selection = useLocalCodexSelection()
  const native = !!catalog?.workspaceView
  const modeLabel = native
    ? zh
      ? '切换到 Codex 独立列表'
      : 'Switch to separate Codex list'
    : zh
      ? '切换到 Orca 工作区视图'
      : 'Switch to Orca workspace view'
  const placement =
    native && placements?.source === catalog && !query.trim() && !archived ? placements : undefined
  const bucket = attachedId ? placement?.attached.get(attachedId) : placement?.separate
  const list = bucket ?? catalog
  const rows =
    list?.threads.filter(
      (row) =>
        row.archived === archived &&
        `${row.project} ${codexAgentTitle(row)}`.toLowerCase().includes(query.trim().toLowerCase())
    ) ?? []
  if (!selection || (attachedId && !bucket)) {
    return null
  }
  return (
    <CodexProjectsSection attached={!!attachedId} expanded={expanded}>
      {!attachedId && (
        <SidebarSectionHeader
          sectionId="local-codex"
          title="Codex"
          fold={{
            collapsed: !expanded,
            label: zh ? '展开或收起 Codex 项目' : 'Toggle Codex projects',
            onToggle: () => setExpanded((v) => !v)
          }}
          actions={
            expanded ? (
              <div className="flex items-center">
                {api.manage && <SkydiveDialog manage={api.manage} zh={zh} />}
                {api.organize && list?.desktop && (
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    title={modeLabel}
                    aria-label={modeLabel}
                    aria-pressed={native}
                    onClick={async () => {
                      try {
                        await api.organize?.({ kind: 'workspaceView', enabled: !native })
                        setSaveFailed(false)
                        refresh((v) => v + 1)
                      } catch {
                        setSaveFailed(true)
                      }
                    }}
                  >
                    {native ? <ListTree size={14} /> : <PanelsTopLeft size={14} />}
                  </Button>
                )}
                {api.manage && (
                  <AddCodexProject
                    manage={api.manage}
                    zh={zh}
                    added={(id) => {
                      setArchived(false)
                      setQuery('')
                      setSearching(false)
                      setReveal({ id })
                      refresh((v) => v + 1)
                    }}
                  />
                )}
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-pressed={archived}
                  aria-label={zh ? '已归档' : 'Archived'}
                  title={zh ? '查看或退出 Orca 归档' : 'Toggle Orca archive'}
                  onClick={() => setArchived((v) => !v)}
                >
                  <Archive size={14} />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={zh ? '搜索 Codex' : 'Search Codex'}
                  aria-pressed={searching}
                  onClick={() => {
                    setSearching((v) => !v)
                    setQuery('')
                  }}
                >
                  <Search size={14} />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={zh ? '刷新 Codex 项目' : 'Refresh Codex projects'}
                  onClick={() => refresh((v) => v + 1)}
                >
                  <RefreshCw size={14} />
                </Button>
              </div>
            ) : null
          }
        />
      )}
      {expanded && (
        <>
          {archived && (
            <div className="px-2 py-1 text-xs">{zh ? '已归档 · 仅 Orca' : 'Archived in Orca'}</div>
          )}
          {saveFailed && (
            <div role="alert" className="px-2 text-xs">
              {zh ? '未能保存，请重试' : 'Could not save. Try again.'}
            </div>
          )}
          {searching && (
            <Input
              className="mb-1 w-full rounded border border-input bg-background px-2 py-1 text-xs"
              value={query}
              aria-label={zh ? '搜索 Codex 项目和会话' : 'Search Codex projects and conversations'}
              placeholder={zh ? '搜索项目和会话' : 'Search projects and conversations'}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <div className="min-h-0 overflow-y-auto scrollbar-sleek">
            {list ? (
              <LocalCodexGroups
                recentFrom={!attachedId && !archived && !query.trim() ? catalog : undefined}
                hostPath={bucket?.hostPath}
                native={native}
                attached={!!attachedId}
                reveal={reveal}
                createChat={!!api.manage && !archived}
                list={list}
                rows={rows}
                grouped={list.desktop}
                locale={locale}
                select={selection.open}
                pinning={pinning}
                pin={
                  api.manage && !archived
                    ? async (row) => {
                        if (!api.manage || pinning) {
                          return
                        }
                        setPinning(row.id)
                        const error = await changePin(api.manage, row, zh)
                        setPinning(undefined)
                        if (error) {
                          toast.error(error)
                        }
                        refresh((v) => v + 1)
                      }
                    : undefined
                }
                removeProject={
                  api.manage && !archived
                    ? (project) => {
                        setRemoveError('')
                        setRemoving(project)
                      }
                    : undefined
                }
                rename={
                  api.manage
                    ? (row) =>
                        setEditor({
                          kind: 'rename',
                          id: row.id,
                          title: row.title,
                          previous: row.title
                        })
                    : undefined
                }
                selectedId={selection.selected?.id}
                unread={selection.unread}
                searching={archived || !!query.trim()}
                change={
                  api.organize
                    ? async (change) => {
                        try {
                          await api.organize?.(change)
                          setSaveFailed(false)
                          if (change.kind === 'archive' && selection.selected?.id === change.id) {
                            selection.close()
                          }
                          refresh((v) => v + 1)
                        } catch {
                          setSaveFailed(true)
                        }
                      }
                    : undefined
                }
                compact
              />
            ) : (
              <p className="px-2 py-1 text-xs text-muted-foreground">
                {failed
                  ? zh
                    ? '无法读取，请刷新'
                    : 'Unavailable. Refresh to retry.'
                  : zh
                    ? '正在读取…'
                    : 'Loading…'}
              </p>
            )}
          </div>
        </>
      )}
      {editor && api.manage && (
        <LocalCodexEditor
          initial={editor}
          manage={api.manage}
          zh={zh}
          close={() => {
            setEditor(undefined)
            refresh((v) => v + 1)
          }}
        />
      )}
      {removing && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              setRemoving(undefined)
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {removeLabel} · {removing.name}
              </DialogTitle>
              <DialogDescription>
                {zh
                  ? '将从官方 Codex Desktop 和 Orca 的项目列表中移除。已有会话移至无项目聊天，磁盘文件保留。'
                  : 'Remove from Codex Desktop and Orca. Existing chats become projectless. Files stay on disk.'}
              </DialogDescription>
            </DialogHeader>
            <p className="break-all text-sm text-muted-foreground">{removing.root}</p>
            {removeError && (
              <p role="alert" className="text-sm text-destructive">
                {removeError}
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setRemoving(undefined)}>
                {zh ? '取消' : 'Cancel'}
              </Button>
              <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
                {removeLabel}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </CodexProjectsSection>
  )
}
