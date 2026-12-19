import { createHash, randomBytes } from 'node:crypto'
import { detectImageFileSignature } from '../../shared/file-content/image-file-signature'
import { originalImageKey, type OriginalChunk } from '../../shared/ai-vault/local-codex-images'
import { unavailable } from './local-codex-files'
import { directory } from './local-codex-verified'
import type { CatalogReader } from './local-codex-catalog'
import { liveFileProject } from './local-codex-project-scope'
import { checkedProjectImage } from './local-codex-project-files'
import { toWindowsHostDrivePath } from '../../shared/file-links/file-uri-path'
import { realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import type { RootContent } from 'mdast'
import { routeNativeChatHref } from '../../shared/native-chat/file-access/native-chat-href-routing'
import type { NativeChatBlock } from '../../shared/native-chat/native-chat-types'
import { CLIPBOARD_IMAGE_MAX_SOURCE_BYTES } from '../../shared/clipboard/clipboard-image'
import { asRecord } from './parsing/session-record-fields'
import type { Call } from './local-codex-connection'

const parser = unified().use(remarkParse)
type Source =
  | { path: string; version: string; projectRoot?: string }
  | { digest: string; turnId: string; itemId: string; index: number | null; cursor?: string }
const salt = randomBytes(32)
const sources = new Map<string, { id: string; cwd: string; source: Source }>()
function register(id: string, cwd: string, source: Source) {
  const key = `orca-codex-image:${createHash('sha256')
    .update(salt)
    .update(JSON.stringify([id, cwd, 'digest' in source ? source.digest : source]))
    .digest('hex')}`
  sources.delete(key)
  sources.set(key, { id, cwd, source })
  if (sources.size > 4096) {
    sources.delete(sources.keys().next().value!)
  }
  return key
}
async function version(path: string) {
  const actual = await realpath(path)
  if (relative(path, actual) !== '') {
    throw unavailable()
  }
  const info = await stat(actual)
  if (!info.isFile() || info.size > CLIPBOARD_IMAGE_MAX_SOURCE_BYTES) {
    throw unavailable()
  }
  return JSON.stringify([info.ino, info.size, info.ctimeMs, info.mtimeMs])
}
export async function imageProject(
  catalog: Awaited<ReturnType<CatalogReader>>,
  owner: string,
  cwd: string,
  call: Call
) {
  return (await liveFileProject(catalog, owner, cwd, call))?.root
}

export async function originalChunk(
  call: Call,
  id: string,
  cwd: string,
  key: string,
  offset: number,
  currentProject?: (afterRead: boolean) => Promise<string | undefined>
): Promise<OriginalChunk> {
  const entry = sources.get(key)
  if (
    !entry ||
    !originalImageKey.test(key) ||
    entry.id !== id ||
    directory(entry.cwd) !== directory(cwd) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 24 * 1024 * 1024
  ) {
    throw unavailable()
  }
  const { source } = entry
  async function verifyFile(afterRead: boolean) {
    if (!('path' in source)) {
      return
    }
    if (source.projectRoot) {
      if ((await currentProject?.(afterRead)) !== source.projectRoot) {
        throw unavailable()
      }
      await checkedProjectImage(source.projectRoot, source.path)
    }
    if ((await version(source.path)) !== source.version) {
      throw unavailable()
    }
  }
  await verifyFile(false)
  const { data, total, header } = await call('imageOriginal', { threadId: id, key, source, offset })
  await verifyFile(true)
  if (
    typeof data !== 'string' ||
    !data.length ||
    data.length > 384 * 1024 ||
    typeof total !== 'number' ||
    !Number.isSafeInteger(total) ||
    total > 24 * 1024 * 1024 ||
    offset + data.length > total ||
    typeof header !== 'string'
  ) {
    throw unavailable()
  }
  const mime = detectImageFileSignature(Buffer.from(header, 'base64'))?.mimeType
  if (!mime || !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime)) {
    throw unavailable()
  }
  return { data, total, mime }
}
const formats = new Map([
  ['.png', 'png'],
  ['.jpeg', 'jpeg'],
  ['.jpg', 'jpeg'],
  ['.webp', 'webp'],
  ['.gif', 'gif']
])
function inside(root: string, path: string) {
  const rel = relative(root, path)
  return (
    root !== parse(root).root &&
    !!rel &&
    !isAbsolute(rel) &&
    rel !== '..' &&
    !rel.startsWith(`..${sep}`)
  )
}
async function filePreview(
  id: string,
  roots: string[],
  source: string,
  project?: () => Promise<string | undefined>
) {
  const route =
    project && isAbsolute(source)
      ? { kind: 'file' as const, pathText: source }
      : routeNativeChatHref(source)
  if (route.kind !== 'file' || /^[\\/]{2}/.test(route.pathText)) {
    return
  }
  const path = resolve(roots[0]!, toWindowsHostDrivePath(route.pathText, roots[0]!, roots[0]!))
  const format = formats.get(extname(path).toLowerCase())
  if (!format) {
    return
  }
  if (!roots.some((root) => inside(root, path))) {
    if (!project || !isAbsolute(route.pathText) || route.pathText.split(/[\\/]/).includes('..')) {
      return
    }
    const projectRoot = await project()
    if (!projectRoot || !inside(projectRoot, path)) {
      return
    }
    await checkedProjectImage(projectRoot, path)
    return register(id, roots[0]!, { path, version: await version(path), projectRoot })
  }
  return register(id, roots[0]!, { path, version: await version(path) })
}
function markdownImages(text: string) {
  const found: { start: number; end: number; source: string; alt: string }[] = []
  function visit(node: RootContent) {
    if (
      node.type === 'image' &&
      node.position?.start.offset !== undefined &&
      node.position.end.offset !== undefined
    ) {
      found.push({
        start: node.position.start.offset,
        end: node.position.end.offset,
        source: node.url,
        alt: node.alt ?? ''
      })
    }
    if ('children' in node) {
      node.children.forEach(visit)
    }
  }
  if (text.includes('![')) {
    parser.parse(text).children.forEach(visit)
  }
  return found
}
export type DesktopPreviews = Map<unknown, { url?: string; blocks?: NativeChatBlock[] }>
export async function desktopPreviews(
  id: string,
  cwd: string,
  home: string,
  result: Record<string, unknown>,
  cursor?: string,
  currentProject?: () => Promise<string | undefined>
) {
  const roots = [resolve(cwd), join(home, 'generated_images', id)]
  const previews: DesktopPreviews = new Map()
  let lookup: Promise<string | undefined> | undefined
  const project = () => (lookup ??= currentProject?.() ?? Promise.resolve(undefined))
  const read = (source: unknown) =>
    typeof source === 'string' ? filePreview(id, roots, source).catch(() => undefined) : undefined
  for (const row of Array.isArray(result.data) ? result.data : []) {
    const item = asRecord(asRecord(row)?.item)
    if (!item) {
      continue
    }
    const turnId = asRecord(row)?.turnId,
      itemId = item.id
    if (typeof turnId !== 'string' || typeof itemId !== 'string') {
      continue
    }
    const inline = (digest: unknown, index: number | null) =>
      typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest)
        ? register(id, cwd, { digest, turnId, itemId, index, cursor })
        : undefined
    if (item.type === 'userMessage' && Array.isArray(item.content)) {
      for (const [index, part] of item.content.entries()) {
        const image = asRecord(part)
        if (!image || !['image', 'localImage'].includes(String(image.type))) {
          continue
        }
        const url =
          image.type === 'image' ? inline(image.originalDigest, index) : await read(image.path)
        item.content[index] = { type: 'image', url: url ?? '' }
      }
    }
    if (item.type === 'imageGeneration' || item.type === 'imageView') {
      const path = item.type === 'imageView' ? item.path : item.savedPath
      const url =
        inline(item.originalDigest, null) ??
        (typeof path === 'string'
          ? await filePreview(id, roots, path, project).catch(() => undefined)
          : undefined)
      if (url) {
        previews.set(row, { url })
      } else if (item.type === 'imageView') {
        item.path = undefined
      }
    }
    if (item.type !== 'agentMessage' || typeof item.text !== 'string') {
      continue
    }
    const blocks: NativeChatBlock[] = []
    let offset = 0
    for (const image of markdownImages(item.text)) {
      const route = routeNativeChatHref(image.source)
      if (route.kind !== 'file') {
        continue
      }
      const url = await read(image.source)
      if (!url) {
        continue
      }
      const before = item.text.slice(offset, image.start)
      if (before.trim()) {
        blocks.push({ type: 'text', text: before })
      }
      blocks.push({ type: 'image-ref', url, alt: image.alt })
      offset = image.end
    }
    if (blocks.length) {
      const tail = item.text.slice(offset)
      if (tail.trim()) {
        blocks.push({ type: 'text', text: tail })
      }
      previews.set(row, { blocks })
    }
  }
  return previews
}
