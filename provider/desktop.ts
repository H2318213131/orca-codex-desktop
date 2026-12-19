// Built from the exact same source tree as the enhanced Orca host.
import { homedir } from 'node:os'
import { join, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { acquireDesktopPeer } from '../workspace/orca/src/main/ai-vault/local-codex-connection'
import { desktopCatalog } from '../workspace/orca/src/main/ai-vault/local-codex-catalog'
import { directory, uuid, verify, checkedThread } from '../workspace/orca/src/main/ai-vault/local-codex-verified'
import { manageProject } from '../workspace/orca/src/main/ai-vault/local-codex-projects'
import { createDesktopSender } from '../workspace/orca/src/main/ai-vault/local-codex-send'
import { forkDesktopChat } from '../workspace/orca/src/main/ai-vault/local-codex-side-chat'
import { unhandledCodexCommand } from '../workspace/orca/src/shared/ai-vault/local-codex-commands'

const title = (s: unknown) => typeof s === 'string' ? s.trim().slice(0, 112) : ''
const check = (ok: unknown) => { if (!ok) throw Error('unavailable') }

export function desktop(verifier: string) {
  const profile = process.env.ORCA_USER_DATA_PATH
  if (process.platform !== 'win32' || !profile || !isAbsolute(profile)) throw Error('unsupported')
  const home = process.env.ORCA_CODEX_DESKTOP_ROOT || join(homedir(), '.codex')
  const connect = () => acquireDesktopPeer(verifier, 19643)
  const cfg = { home, connect, receipts: join(profile, 'codex-panel-receipts') }
  async function catalog() {
    const peer = await connect()
    try {
      const index = await desktopCatalog(home)
      const live = index?.withProjects(await peer.call('projects', {}))
      if (!index || !live) throw Error('offline')
      const threads = []
      for (let i=0; i<index.rows.length; i+=80) {
        const batch=index.rows.slice(i,i+80).filter(t=>uuid.test(t.id))
        if (!batch.length) continue
        const listed=await peer.call('thread/list',{currentAccountOnly:true, includedThreadIds:batch.map(t=>t.id),archived:false,modelProviders:[],limit:100})
        if (!Array.isArray(listed.data)) throw Error('offline')
        for(const raw of listed.data) {
          const source=batch.find(r=>r.id===raw?.id)
          if(!source || raw.attachedToThreadId || raw.ephemeral) continue
          try {
            const {status,updated}=checkedThread(source,raw)
            const row=live.place(source,source.native)
            threads.push({id:row.id,title:title(raw.name)||title(row.title)||'未命名',group:row.group,
              project:title(row.project),pinned:!!row.pinned,updated,active:status.type==='active'})
          } catch { /* Ignore stale or inaccessible rows. */ }
        }
      }
      return {threads:threads.sort((a,b)=>b.updated-a.updated),projects:live.projects.filter(p=>p.revision).map(p=>({id:p.id,name:title(p.name),revision:p.revision}))}
    } finally {peer.close()}
  }
  async function read(id:string) {
    const peer=await connect()
    try {
      const {thread}=await verify(home,id,peer.call)
      const history=await peer.call('thread/items/list',{threadId:id,sortDirection:'desc',limit:40})
      if (!Array.isArray(history.data)) throw Error('offline')
      const messages=[]
      let remaining=7800
      for (const {item} of history.data) {
        if (remaining<=0 || messages.length>=16) break
        const user=item?.type==='userMessage'
        if (!user && item?.type!=='agentMessage') continue
        const value=user ? (item.content??[]).map((p:{type:string;text?:string})=>p.type==='text'?p.text:'[附件]').join(' ') : item.text
        if(typeof value!=='string'||!value.trim()) continue
        const text=value.slice(0,remaining)
        messages.push({user,text:text+(value.length>text.length?'…':'')})
        remaining-=text.length
      }
      const sides=thread && !thread.attachedToThreadId && !thread.ephemeral && typeof thread.cwd==='string'
        ? await forkDesktopChat(cfg,peer.call,{kind:'sideChats',id},thread.cwd).catch(()=>null) : null
      const latest=await verify(home,id,peer.call)
      check(directory(latest.thread?.cwd)===directory(thread?.cwd))
      return {messages:messages.reverse(),partial:!!history.partial||!!history.nextCursor||remaining<=0||messages.length>=16,
        active:latest.status.type==='active', sides:(sides?.sideChats??[]).map(s=>({id:s.id,title:title(s.title)||'侧聊'}))}
    } finally {peer.close()}
  }
  async function send(id:string,text:string) {
    check(uuid.test(id) && !unhandledCodexCommand(text))
    // Never silently steer a turn that started after the user opened the panel.
    const peer=await connect()
    try {
      const {thread,status}=await verify(home,id,peer.call)
      const cwd=directory(thread?.cwd)
      if (!cwd || !['idle','notLoaded'].includes(String(status.type))) return {status:'busy'}
      const bound=createDesktopSender(home,cfg.receipts,connect,{cwd,startOnly:true})
      const state=await bound(id,randomUUID(),text)
      return {status:state==='started'?'ok':state,id}
    } finally {peer.close()}
  }
  async function start(project: {id:string;revision:string}|null,text:string) {
    check(!unhandledCodexCommand(text))
    const body={text,images:[],selection:null,request:randomUUID()}
    const result=await manageProject(project
      ? {kind:'createChat',...body,id:project.id,revision:project.revision}
      : {kind:'createProjectlessChat',...body},()=>cfg)
    return {status:result.status,id:result.threadId}
  }
  return { catalog, read, send, start }
}
