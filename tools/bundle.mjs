import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import assert from 'node:assert/strict'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const orca=join(root,'workspace','orca')
const require=createRequire(join(orca,'package.json'))
const { build }=require('esbuild')
const out=join(root,'plugin/runtime')
const result=await build({
  absWorkingDir:root,entryPoints:['provider/desktop.ts'],outfile:join(out,'provider.cjs'),
  bundle:true,write:false,platform:'node',target:'node24',conditions:['orca-source'],
  metafile:true,format:'cjs',minify:true,legalComments:'inline',
  external:['bufferutil','utf-8-validate']
})
assert.equal(result.outputFiles.length,1)
const output=Object.values(result.metafile.outputs)[0]
for(const dep of output.imports) assert(isBuiltin(dep.path)||['bufferutil','utf-8-validate'].includes(dep.path),dep.path)
const licenses=new Map()
for(const source of Object.keys(output.inputs)){
  if(!source.includes('node_modules/')) continue
  let dir=dirname(resolve(root,source))
  while(!existsSync(join(dir,'LICENSE'))&&!existsSync(join(dir,'LICENSE.md'))){
    assert.notEqual(dir,dirname(dir))
    dir=dirname(dir)
  }
  const pkg=JSON.parse(readFileSync(join(dir,'package.json')))
  assert(['ws','zod','smol-toml'].includes(pkg.name),pkg.name)
  const name=existsSync(join(dir,'LICENSE'))?'LICENSE':'LICENSE.md'
  licenses.set(pkg.name+' '+pkg.version,readFileSync(join(dir,name),'utf8'))
}
const bytes=result.outputFiles[0].contents
assert(bytes.length<1024*1024)
mkdirSync(out,{recursive:true})
writeFileSync(join(out,'provider.cjs'),bytes)
mkdirSync(join(root,'plugin/scripts/native-codex'),{recursive:true})
for (const name of ['Open-Codex.cmd','scripts/native-codex/verify.ps1','scripts/native-codex/open.ps1','scripts/native-codex/desktop.ps1','scripts/native-codex/activate.py','scripts/native-codex/Connect-Skydive.ps1','scripts/native-codex/SkydiveSession.cs','scripts/native-codex/SkydiveWindow.cs']){
  copyFileSync(join(root,'launcher',name),join(root,'plugin',name))
}
writeFileSync(join(out,'NOTICE.txt'),[readFileSync(join(root,'LICENSE'),'utf8'),...[...licenses].sort().map(([k,v])=>k+'\n'+v)].join('\n\n'))
console.log('Bundled',bytes.length,'bytes.',[...licenses.keys()])
