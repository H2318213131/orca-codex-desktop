import type { FileHandle } from 'node:fs/promises'
import { lstatBigInt, readdir, realpath } from '../filesystem/asar-transparent-fs'
import { openLocalRegularFile } from '../filesystem/local-file-io/local-regular-file-read'
import { readFileHandleRange } from '../filesystem/local-file-io/local-file-range-read'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'
import { detectImageFileSignature } from '../../shared/file-content/image-file-signature'
import { toWindowsHostDrivePath } from '../../shared/file-links/file-uri-path'
import { MOBILE_MARKDOWN_READ_MAX_BYTES } from '../../shared/editor/markdown/mobile-markdown-document'
import { basename, extname, isAbsolute, parse, relative, resolve, sep } from 'node:path'
import type {
  DesktopAction,
  DesktopResult
} from '../../shared/ai-vault/contracts/local-codex-actions'
import type { Call } from './local-codex-connection'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { unavailable } from './local-codex-files'

type Request = Extract<DesktopAction, { kind: 'files' | 'preview' }>
const allowed = new Set(
  '.ts .tsx .js .jsx .mjs .cjs .vue .svelte .css .scss .html .py .pyi .rs .go .java .kt .cs .cpp .cc .c .h .hpp .swift .rb .php .lua .sh .ps1 .sql .md .mdx .rst .txt .tex'.split(
    ' '
  )
)
const privateName =
  /(?:secret|credential|(?:^|[._-])env(?:[._-]|$)|password|passwd|private[-_]?key|(?:^|[._-])(?:auth|oauth|tokens?|cookies?|keyring)(?:[._-]|$)|api[-_]?key|access[-_]?token|id_rsa|id_ed25519)/i
const previewExcluded = /^(node_modules|tmp|temp|vendor|__pycache__|dist|out)$/i
const keyFile = /^(?:id_(?:dsa|ecdsa|ed448)|.*\.(?:key|pem|pfx|p12|ppk|jks|keystore|kdbx?))$/i
const unsafeContent =
  /-----BEGIN [^-\n]*PRIVATE KEY-----|(?:password|passwd|api[_-]?key|access[_-]?token|client[_-]?secret|refresh[_-]?token|auth[_-]?token|authorization|bearer)\s*["']?\s*[:=]\s*["']?[^\s"']{6,}|\b(?:sk-[\w-]{18,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[A-Z0-9]{16})|Bearer\s+[a-z0-9._~-]{12,}|:\/\/[^\s/:]+:[^\s/@]+@/i
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
for (const ext of [
  ...imageExtensions,
  '.markdown',
  '.csv',
  '.tsv',
  '.json',
  '.ipynb',
  '.htm',
  '.svg'
]) {
  allowed.add(ext)
}
const sensitiveJson =
  /"(?:[^"]*[_-])?(?:password|passwd|token|key|auth|authorization|secret|credential|credentials|cookie|privateKey|accessToken|refreshToken|apiKey|clientSecret)"\s*:\s*["[{]/i
const chunkSize = 256 * 1024
function previewPart(
  action: Extract<Request, { kind: 'preview' }>,
  path: string,
  text: string,
  imageMime?: DesktopResult['imageMime']
): DesktopResult {
  const version = createHash('sha256').update(text).digest('hex')
  const start = action.offset ?? 0
  if (start > text.length || (start > 0 && version !== action.version)) {
    return { status: 'stale' }
  }
  let end = Math.min(text.length, start + (imageMime ? 3 * chunkSize : chunkSize))
  if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) {
    end--
  }
  return {
    status: 'ok',
    path,
    version,
    imageMime,
    text: text.slice(start, end),
    ...(end < text.length ? { nextOffset: end } : {})
  }
}

async function checked(root: string, path: string, download = false) {
  if (
    !isAbsolute(root) ||
    path.split(/[\\/]/).includes('..') ||
    /^[\\/]{2}/.test(path) ||
    root === parse(root).root ||
    relative(homedir(), root) === '' ||
    /^[\\/]{2}/.test(root) ||
    Array.from(path).some((char) => char.charCodeAt(0) < 32)
  ) {
    throw unavailable()
  }
  const parts = relative(root, resolve(root, path)).split(sep).filter(Boolean)
  if (
    parts.some(
      (p) =>
        p.startsWith('.') ||
        /[~:]|[. ]$/.test(p) ||
        privateName.test(p) ||
        keyFile.test(p) ||
        (!download && previewExcluded.test(p)) ||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)
    )
  ) {
    throw unavailable()
  }
  let absolute = root
  for (const part of parts) {
    absolute = resolve(absolute, part)
    if ((await lstatBigInt(absolute)).isSymbolicLink()) {
      throw unavailable()
    }
  }
  if (relative(absolute, await realpath(absolute)) !== '') {
    throw unavailable()
  }
  const st = await lstatBigInt(absolute)
  const folder = st.isDirectory()
  if (
    st.isSymbolicLink() ||
    (!folder &&
      (!st.isFile() ||
        st.nlink !== 1n ||
        (!download && !allowed.has(extname(absolute).toLowerCase()))))
  ) {
    throw unavailable()
  }
  return { absolute, st, entry: { folder, path: parts.join('/'), name: basename(absolute) } }
}

// A recorded imageView may point into a project's render output, including tmp/.
export async function checkedProjectImage(root: string, path: string) {
  if (!isAbsolute(path) || !imageExtensions.has(extname(path).toLowerCase())) {
    throw unavailable()
  }
  const { absolute, entry } = await checked(root, path, true)
  if (entry.folder) {
    throw unavailable()
  }
  return absolute
}

function hasCredentials(text: string, extension: string) {
  return (
    unsafeContent.test(text) ||
    (['.json', '.ipynb'].includes(extension) && sensitiveJson.test(text))
  )
}

// Retain only the last checked file identity, never its contents or an access grant.
let inspectedVersion: string | undefined

async function checkDownloadContent(handle: FileHandle, size: number, extension: string) {
  const buffer = Buffer.alloc(Math.min(size, 512 * 1024))
  let tail = ''
  for (let offset = 0; offset < size;) {
    const { bytesRead } = await handle.read(
      buffer,
      0,
      Math.min(size - offset, buffer.length),
      offset
    )
    if (!bytesRead) {
      throw unavailable()
    }
    const text = tail + buffer.toString('latin1', 0, bytesRead)
    if (hasCredentials(text, extension)) {
      throw unavailable()
    }
    tail = text.slice(-4096)
    offset += bytesRead
  }
}

export async function projectDownload(
  root: string,
  path: string,
  range?: { offset: number; length: number }
) {
  const { absolute, entry, st } = await checked(root, path, true)
  if (entry.folder || entry.path !== path) {
    throw unavailable()
  }
  const stat = {
    size: Number(st.size),
    mtime: Number(st.mtimeNs) / 1e6,
    ctime: Number(st.ctimeNs) / 1e6,
    mode: Number(st.mode),
    isDirectory: false
  }
  if (!range) {
    return { stat }
  }
  const { handle } = await openLocalRegularFile(absolute)
  const version = (s: typeof st) =>
    [absolute, s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs, s.nlink].join('|')
  const expected = version(st)
  try {
    if (version(await handle.stat({ bigint: true })) !== expected) {
      throw unavailable()
    }
    if (inspectedVersion !== expected) {
      await checkDownloadContent(handle, stat.size, extname(absolute).toLowerCase())
    }
    const chunk = await readFileHandleRange(handle, stat.size, range.offset, range.length)
    if (version((await checked(root, path, true)).st) !== expected) {
      throw unavailable()
    }
    inspectedVersion = expected
    return { stat, chunk }
  } finally {
    await handle.close()
  }
}

export async function projectFileBytes(root: string, path: string) {
  const { absolute, entry, st } = await checked(root, path)
  const extension = extname(absolute).toLowerCase()
  const image = imageExtensions.has(extension)
  const limit = image ? 8 * 1024 * 1024 : MOBILE_MARKDOWN_READ_MAX_BYTES
  if (entry.folder || st.size > BigInt(limit)) {
    throw unavailable()
  }
  const { handle } = await openLocalRegularFile(absolute)
  try {
    const actual = await handle.stat({ bigint: true })
    if (
      actual.dev !== st.dev ||
      actual.ino !== st.ino ||
      actual.nlink !== 1n ||
      actual.size !== st.size
    ) {
      throw unavailable()
    }
    const bytes = Buffer.alloc(Number(st.size) + 1)
    const read = await handle.read(bytes, 0, bytes.length, 0)
    const after = await checked(root, path)
    if (
      read.bytesRead !== Number(st.size) ||
      after.st.ino !== st.ino ||
      after.st.dev !== st.dev ||
      after.st.ctimeNs !== st.ctimeNs
    ) {
      throw unavailable()
    }
    const data = bytes.subarray(0, read.bytesRead)
    const file = { path: entry.path, data }
    if (image) {
      const type = detectImageFileSignature(data)
      if (!type || `.${type.extension}` !== (extension === '.jpeg' ? '.jpg' : extension)) {
        throw unavailable()
      }
      return { ...file, imageMime: type.mimeType }
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, read.bytesRead))
    if (text.includes('\0') || hasCredentials(text, extension)) {
      throw unavailable()
    }
    return { ...file, text }
  } finally {
    await handle.close()
  }
}

async function searchProject(root: string, query: string, call: Call, store?: RuntimeStore) {
  if (store) {
    const { searchQuickOpenFilePaths } =
      await import('../ipc/filesystem/search/filesystem-search-file-paths')
    const result = await searchQuickOpenFilePaths(root, store, {
      query,
      limit: 500,
      followSymlinks: false
    }).catch(() => null)
    if (result?.paths.length) {
      return result.paths
    }
  }
  return (await call('findFiles', { root, query })).paths
}

export async function projectFiles(
  root: string,
  action: Request,
  call: Call,
  includeDownloads = false,
  store?: RuntimeStore
): Promise<DesktopResult> {
  if (action.kind === 'preview') {
    const file = await projectFileBytes(root, toWindowsHostDrivePath(action.path, root, root))
    return 'text' in file
      ? previewPart(action, file.path, file.text)
      : previewPart(action, file.path, file.data.toString('base64'), file.imageMime)
  }
  const { absolute, entry } = await checked(root, action.path, includeDownloads)
  if (!entry.folder) {
    throw unavailable()
  }
  const paths = action.query
    ? await searchProject(absolute, action.query, call, store)
    : await readdir(absolute)
  if (!Array.isArray(paths)) {
    throw unavailable()
  }
  const files: NonNullable<DesktopResult['files']> = []
  for (const name of paths.slice(0, 500)) {
    if (typeof name !== 'string' || isAbsolute(name) || name.split(/[\\/]/).includes('..')) {
      continue
    }
    const child = await checked(root, resolve(absolute, name), includeDownloads).catch(() => null)
    if (child && child.entry.path.length <= 2048) {
      files.push(child.entry)
    }
    if (files.length >= 150) {
      break
    }
  }
  files.sort((a, b) => Number(b.folder) - Number(a.folder) || a.path.localeCompare(b.path))
  return { status: 'ok', files, path: entry.path, more: files.length === 150 || paths.length > 500 }
}
