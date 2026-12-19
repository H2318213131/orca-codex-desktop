import { useLocalCodexList } from '@/components/native-chat/local-codex-sync'
import { useLocalCodexSelection } from '@/components/native-chat/local-codex-selection'
import { LocalCodexGroups } from './LocalCodexGroups'
import { useIntlLocale } from '@/i18n/use-translate'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import type { LocalCodexThread } from '../../../../../../shared/ai-vault/contracts/local-codex-history'

export function LocalCodexHistory() {
  const zh = useIntlLocale().startsWith('zh')
  const [open, setOpen] = useState(false)
  const selection = useLocalCodexSelection()
  if (!selection) {
    return null
  }
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        {zh ? 'Codex · 桌面会话' : 'Codex · Desktop conversations'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <DialogContent className="flex h-[75vh] flex-col sm:max-w-3xl">
            <DialogTitle>{zh ? 'Codex 本机会话' : 'Local Codex history'}</DialogTitle>
            <DialogDescription>
              {zh
                ? '本机记录可能包含历史账号。当前账号可用的桌面会话支持发送文本，归档仅供查看。'
                : 'Local history may include previous accounts. Send text to current desktop conversations. Archives are read-only.'}
            </DialogDescription>
            <HistoryBrowser
              select={(row) => {
                setOpen(false)
                selection.open(row)
              }}
            />
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}

function HistoryBrowser({ select }: { select: (row: LocalCodexThread) => void }) {
  const intlLocale = useIntlLocale()
  const zh = intlLocale.startsWith('zh')
  const [grouped, setGrouped] = useState(true)
  const [query, setQuery] = useState('')
  const [archived, setArchived] = useState(false)
  const [revision, refresh] = useState(0)
  const { list, failed: error, readAt: time } = useLocalCodexList(true, revision)
  const selection = useLocalCodexSelection()
  const busy = !list && !error
  const readAt = time?.toLocaleTimeString(intlLocale)
  const matches = list?.threads.filter(
    (row) =>
      row.archived === archived &&
      `${row.title} ${row.project} ${row.id}`.toLowerCase().includes(query.toLowerCase())
  )
  return (
    <>
      <div className="flex items-center gap-2 text-xs">
        <input
          className="min-w-0 flex-1 rounded border border-input bg-background px-2 py-1"
          placeholder={zh ? '搜索项目或会话' : 'Filter by project or conversation'}
          aria-label="Filter history"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {list?.desktop && (
          <select
            aria-label={zh ? '排列方式' : 'View'}
            className="rounded border border-input bg-background p-1"
            value={grouped ? 'projects' : 'recent'}
            onChange={(e) => setGrouped(e.target.value === 'projects')}
          >
            <option value="projects">{zh ? '按项目' : 'Projects'}</option>
            <option value="recent">{zh ? '最近活动' : 'Recent activity'}</option>
          </select>
        )}
        <label>
          <input
            type="checkbox"
            checked={archived}
            onChange={(e) => setArchived(e.target.checked)}
          />{' '}
          {zh ? '归档' : 'Archived'}
        </label>
        {!busy && !error && (
          <span className="text-muted-foreground">
            {zh ? '读取于' : 'Read at'} {readAt}
          </span>
        )}
        <Button variant="outline" size="sm" disabled={busy} onClick={() => refresh((v) => v + 1)}>
          {zh ? '刷新' : 'Refresh'}
        </Button>
      </div>
      {busy && <p role="status">{zh ? '正在读取本机历史…' : 'Reading local history…'}</p>}
      {error && (
        <p role="alert">
          {zh
            ? '记录受限、不可用或已变化，请刷新重试。'
            : 'History is unavailable, restricted, or has changed. Refresh to try again.'}
        </p>
      )}
      {list && !list.desktop && (
        <p className="text-xs text-muted-foreground">
          {zh
            ? '未找到桌面目录，当前按本地日志显示。'
            : 'Desktop catalog missing. Showing local logs.'}
        </p>
      )}
      {!!list?.skipped && (!list.desktop || archived) && (
        <p className="text-xs text-muted-foreground">
          {zh
            ? '已略过受限、内部或无法读取的日志。'
            : 'Restricted, internal or unreadable logs were skipped.'}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek text-sm">
        {matches?.length === 0 && (
          <p>{zh ? '没有匹配的本机会话。' : 'No matching local conversations.'}</p>
        )}
        {list && matches && (
          <LocalCodexGroups
            list={list}
            rows={matches}
            unread={selection?.unread}
            grouped={list.desktop && grouped}
            searching={!!query}
            locale={intlLocale}
            select={select}
          />
        )}
      </div>
    </>
  )
}
