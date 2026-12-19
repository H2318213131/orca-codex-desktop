import { Fragment, Suspense, useMemo, useState } from 'react'
import { CsvViewer, ImageViewer, MarkdownPreview, MonacoEditor } from '../editor/editor-lazy-views'
import { NativeChatHtmlPreview } from './markdown/code/NativeChatHtmlPreview'
import { useLocalCodexDocument } from '../../../../shared/ai-vault/use-local-codex-document'
import { ListTree } from 'lucide-react'
import EditorViewToggle from '../editor/view-mode/EditorViewToggle'
import { MarkdownPreviewSizeGate } from '../editor/markdown-preview/render-tree/MarkdownPreviewSizeGate'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  FileExplorerEntryContents,
  fileExplorerEntryProps
} from '../right-sidebar/file-explorer/panel/FileExplorerEntryContents'
import { FileExplorerToolbar } from '../right-sidebar/file-explorer/panel/FileExplorerToolbar'
import { useDetailRead } from '../../../../shared/ai-vault/use-local-codex-detail-read'
import type { Manage } from '../../../../shared/ai-vault/contracts/local-codex-actions'
import { detectLanguage } from '../../../../shared/editor-language/editor-language-detect'
const noop = () => {}
type Source = { id: string; manage: Manage; zh: boolean }
type DirectoryProps = Source & {
  path: string
  query: string
  depth: number
  selected?: string
  pick: (path: string) => void
  expanded: ReadonlySet<string>
  toggle: (path: string) => void
}
function Directory(props: DirectoryProps) {
  const { id, manage, zh, path, query, depth, selected, expanded, toggle, pick } = props
  const t = useTranslate()
  const screen = useMemo(() => ({ kind: 'files' as const, path, query }), [path, query])
  const { value } = useDetailRead(id, screen, manage)
  if (!value || value.status !== 'ok' || !value.files?.length) {
    return (
      <p role="status" className="px-3 py-1 text-xs text-muted-foreground">
        {!value
          ? '…'
          : value.status !== 'ok'
            ? zh
              ? '无法读取此目录'
              : 'Folder unavailable'
            : zh
              ? '没有可显示的文件'
              : 'No files to show'}
      </p>
    )
  }
  return (
    <>
      {value.files.map((file) => {
        const isExpanded = expanded.has(file.path)
        const isSelected = selected === file.path
        return (
          <Fragment key={file.path}>
            <button
              type="button"
              data-file-explorer-row=""
              data-selected={isSelected || undefined}
              aria-expanded={file.folder ? isExpanded : undefined}
              {...fileExplorerEntryProps(depth, isSelected)}
              onClick={() => (file.folder ? toggle(file.path) : pick(file.path))}
            >
              <FileExplorerEntryContents
                node={{
                  name: query ? file.path : file.name,
                  path: file.path,
                  relativePath: file.path,
                  isDirectory: file.folder,
                  depth
                }}
                isExpanded={isExpanded}
                isLoading={false}
                isSelected={isSelected}
                nodeStatus={null}
                isIgnored={false}
                statusColor={null}
                t={t}
              />
            </button>
            {file.folder && isExpanded && (
              <Directory {...props} path={file.path} query="" depth={depth + 1} />
            )}
          </Fragment>
        )
      })}
      {value.more && (
        <p className="px-3 text-xs text-muted-foreground">
          {zh ? '仅显示部分结果，请按名称搜索' : 'Showing some results. Search by name for more.'}
        </p>
      )}
    </>
  )
}
export function LocalCodexFiles(
  props: Source & {
    project: string
    landing?: React.ReactNode
    selected?: string
    pick: (path: string) => void
  }
) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(new Set<string>())
  const [revision, refresh] = useState(0)
  return (
    <>
      {!props.landing && (
        <FileExplorerToolbar
          repoName={props.project}
          worktreePath=""
          scopedReadOnly
          refresh={{
            isRefreshing: false,
            showRefreshSpinner: false,
            handleRefresh: () => refresh((r) => r + 1)
          }}
          canRefresh
          canCollapseAll={expanded.size > 0}
          onCollapseAll={() => setExpanded(new Set())}
          showGitIgnoredFilesToggle={false}
          showGitIgnoredFiles={false}
          onToggleGitIgnoredFiles={noop}
          showDotfiles={false}
          onToggleDotfiles={noop}
        />
      )}
      <Input
        aria-label={props.zh ? '搜索文件' : 'Search files'}
        placeholder={props.zh ? '搜索文件' : 'Search files'}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {props.landing && !query.trim() ? (
        props.landing
      ) : (
        <div className="min-h-0 flex-1 overflow-auto scrollbar-sleek">
          <Directory
            {...props}
            path=""
            query={query}
            depth={0}
            key={revision}
            expanded={expanded}
            toggle={(path) =>
              setExpanded((old) => {
                const next = new Set(old)
                if (next.has(path)) {
                  next.delete(path)
                } else {
                  next.add(path)
                }
                return next
              })
            }
          />
        </div>
      )}
    </>
  )
}
export function LocalCodexPreview({
  id,
  manage,
  zh,
  file,
  open,
  insert
}: Source & {
  open: (path: string, line: number) => void
  file: { path: string; line: number }
  insert: (path: string, line: number) => void
}) {
  const screen = useMemo(
    () => ({ kind: 'preview' as const, path: file.path, line: file.line }),
    [file]
  )
  const { value } = useDetailRead(id, screen, manage)
  const [preview, setPreview] = useState(file.line <= 1)
  const [toc, setToc] = useState(false)
  const doc = useLocalCodexDocument(id, manage, value?.path ?? file.path, value?.text, open)
  if (!value || value.status !== 'ok' || !value.path || value.text === undefined) {
    return (
      <p role="status" className="px-3 py-2 text-sm">
        {!value ? '…' : zh ? '此文件暂时无法预览' : 'File preview unavailable'}
      </p>
    )
  }
  const { path, text } = value
  const key = JSON.stringify([id, path])
  const language = detectLanguage(path)
  const rendered = preview && doc.rendered !== null && doc.kind !== 'source'
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-3">
        <span className="min-w-0 flex-1 truncate text-xs" title={path}>
          {path}
        </span>
        {rendered && (doc.kind === 'markdown' || doc.kind === 'notebook') && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-pressed={toc}
            aria-label={zh ? '目录' : 'Table of contents'}
            onClick={() => setToc((v) => !v)}
          >
            <ListTree />
          </Button>
        )}
        {doc.kind !== 'source' && doc.rendered !== null && (
          <EditorViewToggle
            modes={['source', 'preview']}
            value={preview ? 'preview' : 'source'}
            onChange={(mode) => setPreview(mode === 'preview')}
          />
        )}
        <Button variant="ghost" size="sm" onClick={() => insert(path, file.line)}>
          {zh ? '引用到会话' : 'Insert path in chat'}
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        <Suspense fallback={null}>
          {value.imageMime ? (
            <ImageViewer content={text} mimeType={value.imageMime} filePath={path} />
          ) : rendered && doc.kind === 'csv' ? (
            <CsvViewer content={text} filePath={path} preferenceKey={key} />
          ) : rendered && doc.kind === 'html' ? (
            <div className="h-full [&_iframe]:h-full">
              <NativeChatHtmlPreview code={text} />
            </div>
          ) : rendered && doc.kind === 'svg' ? (
            <ImageViewer svgSource={text} mimeType="image/svg+xml" filePath={path} />
          ) : rendered && (doc.kind === 'markdown' || doc.kind === 'notebook') ? (
            <div
              className="h-full"
              onClickCapture={(event) => {
                const href =
                  event.target instanceof Element
                    ? event.target.closest('a')?.getAttribute('href')
                    : null
                if (!href || href.startsWith('#') || /^https?:/i.test(href)) {
                  return
                }
                event.preventDefault()
                event.stopPropagation()
                doc.follow(href)
              }}
            >
              <MarkdownPreviewSizeGate content={doc.rendered!}>
                <MarkdownPreview
                  contentOnly
                  content={doc.rendered!}
                  filePath={path}
                  scrollCacheKey={key}
                  loadDocumentImage={doc.image}
                  showTableOfContents={toc}
                  onCloseTableOfContents={() => setToc(false)}
                />
              </MarkdownPreviewSizeGate>
            </div>
          ) : (
            <MonacoEditor
              key={key + String(rendered)}
              fileId={key}
              filePath={path}
              relativePath={path}
              content={rendered ? doc.rendered! : text}
              viewStateKey={key}
              language={language}
              readOnly
              revealLine={file.line}
              onSave={noop}
              onContentChange={noop}
            />
          )}
        </Suspense>
      </div>
    </div>
  )
}
