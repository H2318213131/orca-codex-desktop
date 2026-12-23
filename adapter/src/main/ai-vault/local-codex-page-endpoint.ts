import { unavailable } from './local-codex-files'
import { asRecord } from './parsing/session-record-fields'

export async function pageEndpoint(port: number) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
    redirect: 'error',
    signal: AbortSignal.timeout(2500)
  })
  if (!response.ok) {
    throw unavailable()
  }
  return desktopPageEndpoint(await response.json(), port)
}

export function desktopPageEndpoint(targets: unknown, port: number) {
  if (!Array.isArray(targets)) {
    throw unavailable()
  }
  const pages = targets.map(asRecord).filter(
    (p) =>
      p?.type === 'page' &&
      typeof p.url === 'string' &&
      /^app:\/\/-\/(?:index\.html)?(?:[?#]|$)/.test(p.url) &&
      // Desktop also hosts the floating pet in index.html.
      new URL(p.url).searchParams.get('initialRoute') !== '/avatar-overlay'
  )
  const url = pages[0]?.webSocketDebuggerUrl
  if (
    pages.length !== 1 ||
    typeof url !== 'string' ||
    !url.startsWith(`ws://127.0.0.1:${port}/devtools/page/`) ||
    !/^\/devtools\/page\/[a-z0-9-]+$/i.test(new URL(url).pathname)
  ) {
    throw unavailable()
  }
  return url
}
