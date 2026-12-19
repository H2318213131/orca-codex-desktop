import type { DesktopResult, Manage } from './contracts/local-codex-actions'
import { routeNativeChatHref } from '../native-chat/file-access/native-chat-href-routing'
import { svgMarkupDataUri } from '../file-preview/svg-document'
import { parseIpynb, concatIpynbMultilineString } from '../file-preview/ipynb-parse'

export async function readProjectDocument(
  manage: Manage,
  id: string,
  path: string,
  current: () => boolean,
  previous?: DesktopResult
): Promise<DesktopResult> {
  const first = await manage({ kind: 'preview', id, path })
  if (first.status !== 'ok' || first.text === undefined || !first.nextOffset) {
    return first
  }
  if (
    previous?.status === 'ok' &&
    first.version &&
    first.version === previous.version &&
    previous.path === first.path
  ) {
    return previous
  }
  const parts = [first.text]
  let offset: number | undefined = first.nextOffset
  while (offset !== undefined) {
    if (!current() || parts.length >= 48 || !first.version) {
      return { status: 'unavailable' } as const
    }
    const part: DesktopResult = await manage({
      kind: 'preview',
      id,
      path,
      offset,
      version: first.version
    })
    if (
      part.status !== 'ok' ||
      part.version !== first.version ||
      part.path !== first.path ||
      part.imageMime !== first.imageMime ||
      !part.text ||
      (part.nextOffset !== undefined && part.nextOffset !== offset + part.text.length)
    ) {
      return { status: 'stale' } as const
    }
    parts.push(part.text)
    offset = part.nextOffset
  }
  return { ...first, nextOffset: undefined, text: parts.join('') }
}

export function documentKind(
  path: string
): 'markdown' | 'notebook' | 'html' | 'svg' | 'csv' | 'source' | 'json' {
  const ext = path.split('.').at(-1)?.toLowerCase()
  switch (ext) {
    case 'md':
    case 'mdx':
    case 'markdown':
      return 'markdown'
    case 'csv':
    case 'tsv':
      return 'csv'
    case 'json':
      return 'json'
    case 'ipynb':
      return 'notebook'
    case 'html':
    case 'htm':
      return 'html'
    case 'svg':
      return 'svg'
    default:
      return 'source'
  }
}

function fenced(code: string, language = '') {
  let length = 3
  for (const match of code.matchAll(/^ {0,3}`+/gm)) {
    length = Math.max(length, match[0].length + 1)
  }
  const fence = '`'.repeat(length)
  return `${fence + language.replace(/[^a-zA-Z0-9+#_-]/g, '')}\n${code}\n${fence}`
}

export function renderDocumentText(path: string, text: string) {
  try {
    const kind = documentKind(path)
    if (kind === 'json') {
      return JSON.stringify(JSON.parse(text), null, 2)
    }
    if (kind !== 'notebook') {
      return text
    }
    const { cells } = parseIpynb(text)
    return cells
      .map((cell) => {
        if (cell.kind === 'markdown') {
          return cell.source
        }
        const outputs = cell.outputs.map((output) => {
          if (output.kind === 'stream') {
            return fenced(output.text)
          }
          if (output.kind === 'error') {
            return fenced(output.traceback || output.message)
          }
          const plain = output.items.find((item) => item.mime === 'text/plain')
          return plain ? fenced(concatIpynbMultilineString(plain.value)) : ''
        })
        return [fenced(cell.source, cell.language), ...outputs].join('\n\n')
      })
      .join('\n\n---\n\n')
  } catch {
    return null
  }
}

export async function projectDocumentImage(manage: Manage, id: string, file: string, href: string) {
  const link = projectDocumentLink(file, href)
  if (link && /\.(png|jpe?g|webp|gif|svg)$/i.test(link.path)) {
    const result = await readProjectDocument(manage, id, link.path, () => true)
    if (result.status === 'ok' && result.text) {
      if (result.imageMime) {
        return `data:${result.imageMime};base64,${result.text}`
      }
      if (result.path && documentKind(result.path) === 'svg') {
        return svgMarkupDataUri(result.text)
      }
    }
  }
  throw new Error('Image unavailable')
}

export function projectDocumentLink(documentPath: string, href: string) {
  const route = routeNativeChatHref(href)
  const raw = route.kind === 'file' ? route.pathText : href.split(/[?#]/, 1)[0]!
  let value: string
  try {
    value = decodeURIComponent(raw).replaceAll('\\', '/')
  } catch {
    return null
  }
  if (!value || value.startsWith('/') || value.includes(':') || value.includes('\0')) {
    return null
  }
  const parts = documentPath.split('/').slice(0, -1)
  for (const part of value.split('/')) {
    if (part === '..') {
      if (!parts.length) {
        return null
      }
      parts.pop()
    } else if (part && part !== '.') {
      parts.push(part)
    }
  }
  return { path: parts.join('/'), line: route.kind === 'file' ? (route.line ?? 1) : 1 }
}
