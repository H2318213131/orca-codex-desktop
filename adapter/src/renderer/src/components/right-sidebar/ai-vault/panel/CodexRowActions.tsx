import { Archive, ArchiveRestore, Pencil, Pin, PinOff } from 'lucide-react'
import { pinLabel } from '../../../../../../shared/ai-vault/contracts/local-codex-actions'
import type {
  LocalCodexThread,
  LocalCodexChange
} from '../../../../../../shared/ai-vault/contracts/local-codex-history'

export function CodexRowActions({
  row,
  zh,
  pin,
  pinning,
  rename,
  renameLabel,
  change
}: {
  row: LocalCodexThread
  zh: boolean
  pin?: (row: LocalCodexThread) => void
  pinning?: string
  rename?: (row: LocalCodexThread) => void
  renameLabel: string
  change?: (change: LocalCodexChange) => void
}) {
  const archiveLabel = row.archived
    ? zh
      ? '恢复会话'
      : 'Restore chat'
    : zh
      ? '仅在 Orca 归档'
      : 'Archive in Orca'
  return (
    <span className="sr-only shrink-0 whitespace-nowrap group-hover/chat:not-sr-only group-has-focus-visible/chat:not-sr-only">
      {pin && !row.access && (
        <button
          type="button"
          className="inline-flex rounded p-1.5 hover:bg-accent"
          disabled={!!pinning}
          aria-label={pinLabel(row.pinned, zh)}
          title={pinLabel(row.pinned, zh)}
          onClick={() => pin(row)}
        >
          {row.pinned ? <PinOff size={14} /> : <Pin size={14} />}
        </button>
      )}
      {rename && !row.access && (
        <button
          type="button"
          className="inline-flex rounded p-1.5 hover:bg-accent"
          aria-label={renameLabel}
          title={renameLabel}
          onClick={() => rename(row)}
        >
          <Pencil size={14} />
        </button>
      )}
      {change && !row.sideParent && (
        <button
          type="button"
          className="inline-flex rounded p-1.5 hover:bg-accent"
          title={archiveLabel}
          aria-label={archiveLabel}
          onClick={() => change({ kind: 'archive', id: row.id, archived: !row.archived })}
        >
          {row.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
        </button>
      )}
    </span>
  )
}
