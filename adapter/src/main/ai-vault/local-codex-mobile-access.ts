export function mobileCodexReadEnabled() {
  return (
    process.env.ORCA_LOCAL_CODEX_MOBILE_READ === '1' &&
    process.env.ORCA_LOCAL_CODEX_CATALOG_READ === '1' &&
    !!process.env.ORCA_LOCAL_CODEX_HISTORY_HOME
  )
}
