import React from 'react'
import { ChevronRight, CircleAlert, CircleSlash, Link, Loader2 } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { FileTypeIcon, FolderIcon } from '@/components/icons/FileTypeIcon'
import { STATUS_LABELS } from '../../../../../../shared/git/status/git-status-labels'
import type { FileExplorerRowProps } from './FileExplorerRow'
import type { useTranslate } from '@/i18n/use-translate'
export function fileExplorerEntryProps(depth: number, isSelected: boolean, isFlashing = false) {
  return {
    className: cn(
      'flex w-full items-center gap-1 rounded-sm px-2 py-1 text-left text-xs transition-colors',
      !isSelected && 'hover:bg-accent hover:text-foreground',
      isSelected && 'text-accent-foreground',
      isFlashing && 'bg-amber-400/20 ring-1 ring-inset ring-amber-400/70'
    ),
    style: { paddingLeft: `${depth * 16 + 8}px` }
  }
}
export function FileExplorerEntryContents({
  node,
  isExpanded,
  isLoading,
  showLoadError,
  loadError,
  isSelected,
  nodeStatus,
  isIgnored,
  statusColor,
  t
}: Pick<
  FileExplorerRowProps,
  | 'node'
  | 'isExpanded'
  | 'isLoading'
  | 'loadError'
  | 'isSelected'
  | 'nodeStatus'
  | 'isIgnored'
  | 'statusColor'
> & { showLoadError?: boolean; t: ReturnType<typeof useTranslate> }) {
  return (
    <>
      {' '}
      {node.isDirectory ? (
        <>
          <ChevronRight
            className={cn(
              'size-3 shrink-0 text-muted-foreground transition-transform',
              isExpanded && 'rotate-90'
            )}
          />
          {isLoading ? (
            <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" />
          ) : showLoadError ? (
            <CircleAlert className="size-3 shrink-0 text-destructive" />
          ) : (
            <FolderIcon
              folderPath={node.name}
              open={isExpanded}
              className="size-3 shrink-0 text-muted-foreground"
            />
          )}
        </>
      ) : (
        <>
          <span className="size-3 shrink-0" />
          {node.isSymlink ? (
            <Link className="size-3 shrink-0 text-muted-foreground" />
          ) : (
            React.createElement(FileTypeIcon, {
              filePath: node.relativePath || node.name,
              className: 'size-3 shrink-0 text-muted-foreground'
            })
          )}
        </>
      )}
      <span
        className={cn(
          'truncate',
          isSelected && !nodeStatus && !isIgnored && 'text-accent-foreground',
          // Reserve space for italic overhang so truncation does not clip the final letter.
          isIgnored && 'italic pr-0.5'
        )}
        style={
          nodeStatus
            ? { color: statusColor ?? undefined }
            : isIgnored
              ? { color: 'var(--git-decoration-ignored)' }
              : undefined
        }
      >
        {node.name}
      </span>
      {showLoadError ? (
        <span className="w-0 flex-1 truncate text-destructive" title={loadError ?? undefined}>
          {loadError}
        </span>
      ) : null}
      {nodeStatus ? (
        <span
          className="ml-auto shrink-0 text-[10px] font-semibold tracking-wide mr-2"
          style={{ color: statusColor ?? undefined }}
        >
          {STATUS_LABELS[nodeStatus]}
        </span>
      ) : isIgnored ? (
        <CircleSlash
          aria-label={t(
            'auto.components.right.sidebar.FileExplorerRow.e26010014a',
            'Ignored by .gitignore'
          )}
          className="ml-auto size-3 shrink-0 mr-2"
          style={{ color: 'var(--git-decoration-ignored)' }}
        />
      ) : null}
    </>
  )
}
