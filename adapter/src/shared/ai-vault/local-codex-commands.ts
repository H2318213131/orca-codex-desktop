export const MAX_TEXT_BYTES = 128 * 1024

// A command that the native composer didn't claim must not become a paid model prompt.
export function unhandledCodexCommand(text: string) {
  return /^\/[\p{L}\p{N}_:-]+(?=\s|$)/u.exec(text.trimStart())?.[0]
}
export function unsupportedCommandNotice(name: string, zh: boolean) {
  return zh
    ? `当前会话不支持 ${name}，请在 Codex 桌面端使用。`
    : `${name} is unavailable here. Use Codex Desktop.`
}
