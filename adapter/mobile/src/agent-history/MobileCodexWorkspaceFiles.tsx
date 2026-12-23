import { MobileDocumentPreview } from '../files/media/MobileDocumentPreview'
import { WorkspaceExecutionHostContext } from '../navigation/workspace-execution-host'
import type { MobileWorktreeFileMedia } from '../files/media/mobile-file-media'
import { useState, useMemo } from 'react'
import { ActivityIndicator, ScrollView, View } from 'react-native'
import { Search, Link, File } from 'lucide-react-native'
import type { ActionSheetAction } from '../components/sheets/ActionSheetModal'
import { getRuntimePathBasename } from '../../../src/shared/file-access/cross-platform-path'
import { useDetailRead } from '../../../src/shared/ai-vault/use-local-codex-detail-read'
import type {
  Manage,
  DesktopResult
} from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import { TreeRow } from '../files/explorer/mobile-file-explorer-row'
import { useMobileFileExplorerRowActions } from '../files/explorer/mobile-file-explorer-row-actions-sheet'
import type { TreeNode } from '../files/explorer/file-tree'
import { codexActivePane } from '../../../src/shared/ai-vault/local-codex-active'
import {
  MobileFilePreviewMenuButton,
  useFilePreviewCopyActions
} from '../files/preview/MobileFilePreviewMoreButton'
import { MobileFilePreviewSourceText } from '../files/preview/MobileFilePreviewSourceText'
import { MobileFileMarkdownPreview } from '../files/markdown/MobileFileMarkdownPreview'
import {
  MobilePreviewSourceTabs,
  previewSourceSwitchLabels,
  usePreviewSourceMode
} from '../files/preview/documents/MobilePreviewSourceTabs'
import { MobileCodexCsv } from './MobileCodexCsv'
import { MobilePanZoomImage } from '../files/media/presentation/MobilePanZoomImage'
import { MobileHtmlPreview } from '../files/preview/documents/MobileHtmlPreview'
import { MobileSvgPreview } from '../files/preview/documents/MobileSvgPreview'
import { useLocalCodexDocument } from '../../../src/shared/ai-vault/use-local-codex-document'
import { utf8ByteLength } from '../../../src/shared/editor/markdown/mobile-markdown-document'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { MobileStateView } from '../components/feedback/MobileStateView'
import { TextField } from '../components/composer-input/TextField'
import { ListRow } from '../components/list/ListGroup'
import { layout, spacing } from '../theme/mobile-theme'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

export type FilePane = { kind: 'files' } | { kind: 'preview'; path: string; line: number }
type Props = { id: string; manage: Manage; zh: boolean }
const plain = () => ({ status: null, ignored: false })
function Directory({
  id,
  manage,
  zh,
  path,
  query,
  depth,
  actions,
  pick
}: Props & {
  path: string
  query: string
  depth: number
  pick: (path: string) => void
  actions: (node: TreeNode) => void
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const request = useMemo(() => ({ kind: 'files' as const, path, query }), [path, query])
  const { value } = useDetailRead(id, request, manage)
  if (!value) {
    return <ActivityIndicator />
  }
  if (value.status !== 'ok') {
    return <ListRow title={zh ? '无法读取此目录' : 'Folder unavailable'} />
  }
  return (
    <>
      {value.files?.map((file) => {
        const isExpanded = expanded.has(file.path)
        return (
          <View key={file.path}>
            <TreeRow
              item={{
                kind: file.folder ? 'directory' : 'text',
                relativePath: file.path,
                name: file.name,
                depth,
                id: file.path,
                ...(query
                  ? { folder: file.path.slice(0, Math.max(0, file.path.lastIndexOf('/'))) }
                  : {})
              }}
              paddingLeft={layout.screenInset + Math.min(depth, 6) * spacing.lg}
              isExpanded={isExpanded}
              decorate={plain}
              onOpenActions={actions}
              onPreviewFile={(relativePath) => pick(relativePath)}
              onToggleDirectory={(target) =>
                setExpanded((old) => {
                  const next = new Set(old)
                  if (next.has(target)) {
                    next.delete(target)
                  } else {
                    next.add(target)
                  }
                  return next
                })
              }
            />
            {isExpanded && file.folder && (
              <Directory
                id={id}
                manage={manage}
                zh={zh}
                path={file.path}
                query=""
                depth={depth + 1}
                actions={actions}
                pick={pick}
              />
            )}
          </View>
        )
      })}
      {value.files?.length === 0 && (
        <ListRow title={zh ? '没有可显示的文件' : 'No files to show'} />
      )}
      {value.more && (
        <ListRow
          title={
            zh ? '仅显示部分文件，可输入名称搜索' : 'Showing some files. Search by name for more.'
          }
        />
      )}
    </>
  )
}
type ExplorerProps = Props & {
  hostId: string
  notify: (message: string) => void
  pick: (path: string) => void
}
function Explorer({ id, manage, zh, pick, hostId, notify }: ExplorerProps) {
  const [query, setQuery] = useState('')
  const colors = useMobileColors()
  const { openRowActions, rowActionsSheet } = useMobileFileExplorerRowActions({
    hostId,
    shareLabel: zh ? '下载 / 分享' : 'Download / Share',
    client: null,
    target: { exec: 'local', worktree: codexActivePane(id) },
    canMutate: false,
    upload: null,
    showToast: notify,
    onCreated: () => {},
    onMoved: () => {},
    onRemoved: () => {}
  })
  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: spacing.md }}>
        <TextField
          leading={<Search size={16} color={colors.textSecondary} />}
          placeholder={zh ? '搜索文件' : 'Search files'}
          value={query}
          onChangeText={setQuery}
        />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Directory
          id={id}
          manage={manage}
          zh={zh}
          path=""
          query={query}
          depth={0}
          pick={pick}
          actions={openRowActions}
        />
      </ScrollView>
      {rowActionsSheet}
    </View>
  )
}
export function CodexFileMenu({
  download,
  path,
  text,
  zh,
  insert,
  notify
}: {
  download?: ActionSheetAction
  path?: string
  text?: string
  zh: boolean
  insert: (path: string) => void
  notify: (msg: string) => void
}) {
  const actions = useFilePreviewCopyActions(path ?? '', text ?? null, false, notify)
  return (
    <MobileFilePreviewMenuButton
      actions={[
        ...(download ? [download] : []),
        ...actions,
        {
          id: 'reference',
          label: zh ? '引用到会话' : 'Insert path in chat',
          icon: Link,
          disabled: !path,
          onPress: () => {
            if (path) {
              insert(path)
            }
          }
        }
      ]}
    />
  )
}
export function MobileCodexWorkspaceFiles(
  props: ExplorerProps & {
    pane: FilePane
    download?: ActionSheetAction
    pick: (path: string, line?: number) => void
    presentationFile?: MobileWorktreeFileMedia | null
    preview?: DesktopResult
  }
) {
  const t = useMobileTranslation()
  const initialLine =
    props.pane.kind === 'preview' && props.pane.line > 1 ? props.pane.line : undefined
  const [mode, setMode] = usePreviewSourceMode(props.preview?.path ?? '', initialLine)
  const doc = useLocalCodexDocument(
    props.id,
    props.manage,
    props.preview?.path ?? '',
    props.preview?.text,
    props.pick
  )
  if (props.pane.kind === 'files') {
    return <Explorer {...props} />
  }
  if (props.presentationFile) {
    return (
      <WorkspaceExecutionHostContext value={undefined}>
        <MobileDocumentPreview
          key={JSON.stringify([props.hostId, props.id, props.presentationFile.relativePath])}
          media={props.presentationFile}
          kind="office"
        />
      </WorkspaceExecutionHostContext>
    )
  }
  if (!props.preview) {
    return <ActivityIndicator />
  }
  if (props.preview.status !== 'ok' || props.preview.text === undefined || !props.preview.path) {
    const { path, line } = props.pane
    const { download, zh } = props
    const retry = { label: t('common.retry', 'Retry'), onPress: () => props.pick(path, line) }
    return (
      <MobileStateView
        icon={File}
        title={
          download?.loading
            ? zh
              ? '正在下载…'
              : 'Downloading…'
            : zh
              ? '此文件暂时无法预览'
              : 'File preview unavailable'
        }
        message={download?.hint ?? getRuntimePathBasename(path)}
        loading={download?.loading}
        action={download?.loading ? null : download && !download.disabled ? download : retry}
        secondaryAction={download && !download.disabled ? retry : null}
      />
    )
  }
  const { path, text } = props.preview
  if (props.preview.imageMime) {
    return (
      <MobilePanZoomImage
        key={path}
        uri={'data:' + props.preview.imageMime + ';base64,' + text}
        label={path}
      />
    )
  }
  const source = (
    <MobileFilePreviewSourceText
      key={path}
      relativePath={path}
      content={text}
      initialLine={initialLine}
    />
  )
  const { kind, rendered } = doc
  if (kind === 'source' || rendered === null) {
    return source
  }
  const labels =
    kind === 'csv' || kind === 'json' || kind === 'notebook'
      ? {
          previewLabel: t('files.fileMarkdownPreview.previewMode', 'Preview'),
          sourceLabel: t('files.fileMarkdownPreview.sourceMode', 'Source')
        }
      : previewSourceSwitchLabels(
          {
            status: 'ready',
            kind,
            content: text,
            byteLength: utf8ByteLength(text),
            truncated: false
          },
          false,
          t
        )
  function body() {
    if (mode === 'source' || rendered === null) {
      return source
    }
    if (kind === 'csv') {
      return <MobileCodexCsv path={path} text={text} source={source} />
    }
    if (kind === 'html') {
      return <MobileHtmlPreview sealed html={text} mode={mode} renderSource={() => source} />
    }
    if (kind === 'svg') {
      return <MobileSvgPreview markup={text} title={path} mode={mode} renderSource={() => source} />
    }
    if (kind === 'json') {
      return <MobileFilePreviewSourceText relativePath={path} content={rendered} />
    }
    return (
      <MobileFileMarkdownPreview
        mode={mode}
        relativePath={path}
        content={rendered}
        truncated={false}
        byteLength={utf8ByteLength(rendered)}
        onOpenFile={doc.follow}
        loadImage={doc.image}
      />
    )
  }
  return (
    <View key={path} style={{ flex: 1, minHeight: 0 }}>
      {labels && <MobilePreviewSourceTabs mode={mode} onModeChange={setMode} {...labels} />}
      {body()}
    </View>
  )
}
