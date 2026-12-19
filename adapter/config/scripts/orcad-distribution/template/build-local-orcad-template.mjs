// Build the checkout's SSH server using the native binaries of its matching packaged release.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  ORCAD_CHILD_ENTRY_POINTS,
  buildOrcadCli,
  buildOrcadEntry,
  buildOrcadLauncher,
  buildOrcadWorker,
  orcadChildOutputFilename
} from '../server-bundle/orcad-entry-build.mjs'
import {
  readOrcadMobileWebAssetFilenames,
  stageOrcadMobileWebBundle
} from '../server-bundle/orcad-mobile-web-bundle.mjs'
import {
  ORCAD_CLI_ENTRY_FILENAME,
  ORCAD_CLI_PACKAGE_FILENAME,
  ORCAD_LAUNCHER_FILENAME,
  ORCAD_MOBILE_WEB_DIR,
  ORCAD_SERVER_ENTRY_FILENAME,
  ORCAD_TEMPLATE_MANIFEST_FILENAME,
  orcadRipgrepArtifact,
  orcadTemplateCommonFilenames
} from '../../../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts'
import verification from './verify-packaged-orcad-template.cjs'
import { assertTemplateBuildAllowed } from './build-orcad-template.mjs'
import { resolveBuildSourceCommit } from '../../build-identity/build-source-commit.mjs'

if (!process.argv[2]) {
  throw new Error('Pass the extracted resources directory of the matching Orca release')
}
const root = resolve(import.meta.dirname, '../../../..')
const resources = resolve(process.argv[2])
const source = join(resources, 'orcad-template')
const dest = join(root, 'out', 'orcad-template')
if (existsSync(dest)) {
  throw new Error(`A published template already exists at ${dest}`)
}
assertTemplateBuildAllowed()
verification.verifyPackagedOrcadTemplate(resources)
const manifest = JSON.parse(readFileSync(join(source, ORCAD_TEMPLATE_MANIFEST_FILENAME), 'utf8'))
const shared = manifest.packagedCommonPaths ?? {}
const cliPackage = JSON.parse(
  readFileSync(
    join(
      shared[ORCAD_CLI_PACKAGE_FILENAME] ? resources : source,
      shared[ORCAD_CLI_PACKAGE_FILENAME] ?? ORCAD_CLI_PACKAGE_FILENAME
    ),
    'utf8'
  )
)
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const base = execFileSync('git', ['rev-parse', `v${version}^{commit}`], {
  cwd: root,
  encoding: 'utf8'
}).trim()
if (manifest.schemaVersion !== 5 || cliPackage.version !== version || cliPackage.commit !== base) {
  throw new Error('Expected the matching tagged Node release template')
}
const stage = mkdtempSync(join(dirname(dest), '.ssh-template-'))
const template = join(stage, 'orcad-template')
try {
  cpSync(source, template, {
    recursive: true,
    filter: (path) => path !== join(source, ORCAD_MOBILE_WEB_DIR)
  })
  for (const [name, packaged] of Object.entries(shared)) {
    if (!name.startsWith(`${ORCAD_MOBILE_WEB_DIR}/`)) {
      cpSync(join(resources, packaged), join(template, name))
    }
  }
  for (const [target, slot] of Object.entries(manifest.targets)) {
    const dir = join(template, 'targets', target)
    if (slot.packagedRipgrep) {
      const binary = orcadRipgrepArtifact(target)
      cpSync(join(resources, binary), join(dir, binary))
      delete slot.packagedRipgrep
    }
    if (slot.packagedBrowser) {
      cpSync(join(resources, slot.browserName), join(dir, slot.browserName))
      delete slot.packagedBrowser
    }
  }
  stageOrcadMobileWebBundle(template)
  await buildOrcadEntry(join(template, ORCAD_SERVER_ENTRY_FILENAME))
  await buildOrcadLauncher(join(template, ORCAD_LAUNCHER_FILENAME))
  await buildOrcadCli(join(template, ORCAD_CLI_ENTRY_FILENAME))
  for (const entry of Object.values(ORCAD_CHILD_ENTRY_POINTS)) {
    await buildOrcadWorker(join(root, entry), join(template, orcadChildOutputFilename(entry)))
  }
  writeFileSync(
    join(template, ORCAD_CLI_PACKAGE_FILENAME),
    `${JSON.stringify({ ...cliPackage, commit: resolveBuildSourceCommit() })}\n`
  )
  const common = orcadTemplateCommonFilenames(readOrcadMobileWebAssetFilenames(template))
  const commonSha256 = Object.fromEntries(
    common.map((name) => [
      name,
      createHash('sha256')
        .update(readFileSync(join(template, name)))
        .digest('hex')
    ])
  )
  const published = { schemaVersion: 3, commonSha256, targets: manifest.targets }
  writeFileSync(
    join(template, ORCAD_TEMPLATE_MANIFEST_FILENAME),
    `${JSON.stringify(published, null, 2)}\n`
  )
  verification.verifyPackagedOrcadTemplate(stage)
  renameSync(template, dest)
  console.log('Published local SSH server template at', dest)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
