import { realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'

// esbuild keeps a whole namespace used as a value: `import { z }` or `z.core` ships ~200 KB of zod locale tables.
const ZOD_LOCALE_TABLE_INPUT = /\/zod\/v4\/locales\/(?!en\.js$)[^/]+$/

function assertNoZodLocaleTables(metafile) {
  const leaked = Object.values(metafile.outputs).flatMap(({ inputs }) =>
    Object.entries(inputs)
      .filter(
        ([input, { bytesInOutput }]) => bytesInOutput > 0 && ZOD_LOCALE_TABLE_INPUT.test(input)
      )
      .map(([input]) => input)
  )
  if (leaked.length > 0) {
    throw new Error(
      `[build-mobile-web-app-bundle] ${String(leaked.length)} zod locale tables reached the page (${leaked[0]}, …); ` +
        "use `import * as z from 'zod'`, and import nested namespaces like `z.core` directly"
    )
  }
}

export function assertMobileWebBundlePackages(metafile, mobileDir) {
  const reactEntries = Object.keys(metafile.inputs).filter(
    (input) =>
      input.endsWith('/node_modules/react/index.js') || input === 'node_modules/react/index.js'
  )
  const mobileReactEntry = realpathSync(join(mobileDir, 'node_modules', 'react', 'index.js'))
  if (
    reactEntries.length !== 1 ||
    realpathSync(resolve(mobileDir, reactEntries[0])) !== mobileReactEntry
  ) {
    throw new Error(
      '[build-mobile-web-app-bundle] Shared hooks and mobile pages must use mobile React'
    )
  }
  assertNoZodLocaleTables(metafile)
}
