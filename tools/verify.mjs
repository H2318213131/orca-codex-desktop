import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync, readdirSync, existsSync, realpathSync} from 'node:fs'
import {dirname, join, relative, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
const root=dirname(dirname(fileURLToPath(import.meta.url)))
const read=name=>readFileSync(join(root,name))
const manifest=JSON.parse(read('plugin/orca-plugin.json'))
assert.equal(manifest.id,'codex-desktop-bridge')
assert.deepEqual(manifest.capabilities,[{kind:'settings:own'}])
assert.equal(manifest.contributes.settings.find(s=>s.key==='allowSend')?.default,false)
assert(read('launcher/scripts/native-codex/verify.ps1').equals(read('plugin/runtime/verify.ps1')))
const key=manifest.id+'-'+manifest.version+'.zip'
assert.equal(createHash('sha256').update(read('release/'+key)).digest('hex')+'  '+key,read('release/SHA256SUMS').toString().trim())
const names=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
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
