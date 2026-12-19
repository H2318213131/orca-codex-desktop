import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync, cpSync, mkdirSync, readdirSync, lstatSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const version = JSON.parse(readFileSync(join(root, 'host/version.json')))
const work = join(root, 'workspace')
const repo = join(work, 'orca')
const git = (...args) => execFileSync('git', ['-C', repo, ...args], {
  encoding: 'utf8', maxBuffer: 32*1024*1024, windowsHide: true
}).trim()
const options = process.argv.slice(2)
assert(options.length === 0 || options.length === 2 && options[0] === '--local', 'Usage: node tools/prepare.mjs [--local /path/to/orca-git]')
if (existsSync(repo)) throw Error('workspace/orca already exists. Use a fresh clone of this distribution.')
mkdirSync(work, {recursive:true})
assert(!lstatSync(work).isSymbolicLink())
const source = options.length ? ['--local', '--no-checkout', resolve(options[1])] :
  ['--depth=1', '--branch', 'v'+version.orca, '--no-checkout', 'https://github.com/stablyai/orca.git']
execFileSync('git',['clone',...source,repo],{stdio:'inherit',windowsHide:true})
git('config','core.autocrlf','false')
git('config','core.longpaths','true')
git('checkout','--detach',version.base)
assert.equal(git('rev-parse','HEAD^{tree}'),version.baseTree)
function overlay(from) {
  const dir=join(root,from)
  for(const item of readdirSync(dir,{recursive:true,withFileTypes:true})) {
    if (item.isDirectory()) continue
    assert(item.isFile() && !item.isSymbolicLink())
    const path=join(item.parentPath,item.name)
    const target=relative(dir,path).split(sep).join('/')
    assert(/^(src|config|mobile)\//.test(target) && !existsSync(join(repo,target)),target)
  }
  cpSync(dir,repo,{recursive:true,force:false,errorOnExist:true})
  git('add','-f','--',...readdirSync(dir,{recursive:true,withFileTypes:true})
    .filter(i=>i.isFile()).map(i=>relative(dir,join(i.parentPath,i.name)).split(sep).join('/')))
}
function patch(name) {
  const path=join(root,'host',name)
  git('apply','--index','--check','--whitespace=nowarn',path)
  git('apply','--index','--whitespace=nowarn',path)
}
patch('orca.patch')
overlay('adapter')
assert.equal(git('write-tree'), version.adaptedTree,'The restored source tree differs from the audited version')
console.log('Restored and verified the complete adapter tree', version.adaptedTree)
patch('activation.patch')
overlay('native')
assert.equal(git('write-tree'),version.pluginTree,'Unexpected plugin host tree')
console.log('Verified the native plugin host',version.pluginTree)
cpSync(join(root,'launcher'),work,{recursive:true,force:false,errorOnExist:true})
console.log('Prepared',repo)
