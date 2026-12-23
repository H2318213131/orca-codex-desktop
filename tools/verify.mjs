import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync, readdirSync, existsSync, realpathSync, lstatSync} from 'node:fs'
import {dirname, join, relative, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
const root=dirname(dirname(fileURLToPath(import.meta.url)))
const read=name=>readFileSync(join(root,name))
const manifest=JSON.parse(read('plugin/orca-plugin.json'))
assert.equal(manifest.id,'codex-desktop-bridge')
assert.equal(manifest.execution,'trusted-worker')
assert.equal(manifest.main,'worker/main.mjs')
assert.deepEqual(manifest.contributes.panels.map(({id,ui,entry})=>({id,ui,entry})),[
  {id:'conversations',ui:'components',entry:'src/panel.tsx'}
])
assert.deepEqual(manifest.capabilities,[{kind:'settings:own'}])
assert.equal(manifest.contributes.settings.find(s=>s.key==='allowSend')?.default,false)
assert.equal(manifest.contributes.settings.find(s=>s.key==='allowSkydive')?.default,false)
for (const name of ['Open-Codex.cmd','scripts/native-codex/verify.ps1','scripts/native-codex/open.ps1','scripts/native-codex/desktop.ps1','scripts/native-codex/activate.py','scripts/native-codex/Connect-Skydive.ps1','scripts/native-codex/SkydiveSession.cs','scripts/native-codex/SkydiveWindow.cs']){
  assert(read('launcher/'+name).equals(read('plugin/'+name)),name)
}
const key=manifest.id+'-'+manifest.version+'.zip'
const gate=read('native/src/main/ai-vault/codex-plugin.ts').toString()
assert(gate.includes("entry.manifest.version === '"+manifest.version+"'"),'Native version differs')
// Offline equivalent of Orca 1.4.295 hashPluginTree, checked against plugin inspect on the ZIP.
const payload=createHash('sha256').update('orca-plugin-tree-v1\0')
function digestDir(dir){
  for (const name of readdirSync(dir).sort()){
    if (name==='.orca' || name==='.git')continue
    const p=join(dir,name)
    const stat=lstatSync(p)
    assert(!stat.isSymbolicLink())
    if(stat.isDirectory()){digestDir(p);continue}
    const rel=relative(join(root,'plugin'),p).split(sep).join('/')
    for (const bytes of [Buffer.from(rel),readFileSync(p)]){
      const frame=Buffer.alloc(8)
      frame.writeBigUInt64BE(BigInt(bytes.length))
      payload.update(frame).update(bytes)
    }
  }
}
digestDir(join(root,'plugin'))
assert(gate.includes(payload.digest('hex')), 'Plugin files no longer match the reviewed release')
const archives = read('release/SHA256SUMS').toString().trim().split(/\r?\n/)
assert(archives.some(line=>line.endsWith('  '+key)))
for(const line of archives){
  const [digest,file]=line.split('  ')
  assert(/^codex-desktop-bridge-[\d.]+\.zip$/.test(file))
  assert.equal(createHash('sha256').update(read('release/'+file)).digest('hex'),digest,file)
}
const names=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
for (const doc of ['README.md','docs/architecture.md','docs/enhanced.md','docs/verification.md']) {
  const text=read(doc).toString()
  for (const [,link] of text.matchAll(/(?:\]\(|(?:srcset|src|href)=")([^"\s)]+)/g)) {
    if (/^(?:https?:|#)/.test(link)) continue
    const target=relative(root,join(root,dirname(doc),decodeURIComponent(link.split(/[?#]/)[0]))).split(sep).join('/')
    assert(names.some(n=>n===target||n.startsWith(target+'/')),doc+' links to missing '+link)
  }
}
assert(read('README.md').toString().includes('release/'+key),'The front page must link to the current package')
for(const name of names){
  assert(!/^(?:workspace\/|\.agent|\.runtime|tmp\/|node_modules\/)|(^|\/)(?:\.env[^/]*|\.orca|auth\.json|credentials?|\.ssh|.*\.(?:log|db|sqlite|pem|pfx|key|exe|node))($|\/)/i.test(name),name)
  assert(realpathSync(join(root,name)).startsWith(realpathSync(root)+sep))
  if(name.endsWith('.zip'))continue
  const value=read(name).toString()
  assert(!/(?:github_pat_|gh[pousr]_|sk-proj-|sk-ant-|xoxb-|AKIA)[a-zA-Z0-9_-]{14,}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|Bearer [a-zA-Z0-9._-]{24,}|:\/\/[^/\s:@]+:[^/\s@]+@[A-Za-z0-9.-]+/.test(value),name)
}
console.log('Checked',names.length,'tracked paths, settings, verifier and archive.')
const app=join(root,'workspace','orca')
if(existsSync(join(app,'.git'))){
  const git=(...a)=>execFileSync('git',['-C',app,...a],{encoding:'utf8',windowsHide:true}).trim()
  const v=JSON.parse(read('host/version.json'))
  assert.equal(git('rev-parse','HEAD'),v.base)
  assert.equal(git('write-tree'),v.pluginTree)
  const modified=new Set(git('diff','--name-only',v.adaptedTree,v.pluginTree).split('\n'))
  for(const prefix of ['adapter','native']){
    for(const item of readdirSync(join(root,prefix),{recursive:true,withFileTypes:true})){
      if(!item.isFile())continue
      const file=join(item.parentPath,item.name)
      const name=relative(join(root,prefix),file)
      if(prefix==='adapter'&&modified.has(name.split(sep).join('/')))continue
      assert(readFileSync(file).equals(readFileSync(join(app,name))),name)
    }
  }
  console.log('Host tree verified',v.pluginTree)
}
