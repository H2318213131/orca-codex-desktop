import { desktopPins } from './local-codex-page-pins'
export const desktopActions = `
  ${desktopPins}
  if(method==='goalRead'||method==='goal'){
    const {threadId,change,previous}=params
    const read=async()=>client.sendRequest('thread/goal/get',{threadId})
    let current
    try{current=await read()}catch{return {status:'unavailable'}}
    if(method==='goalRead'){
      if(current.goal===null){
        const completed=(await client.getConversation(threadId))?.completedThreadGoal
        if(completed?.status==='complete')return {goal:completed}
      }
      return current
    }
    const goal=current.goal
    const replacingCompleted=goal===null&&previous?.status==='complete'&&change.kind==='set'
    if(goal===undefined||(!replacingCompleted&&(!goal)!==(!previous))||goal&&(
      goal.createdAt*1000!==previous.createdAt||goal.status!==previous.status||goal.objective!==previous.objective
    ))return {status:'stale'}
    if(change.kind==='set')await client.setThreadGoal(threadId,{objective:change.objective})
    else if(!goal)return {status:'stale'}
    else if(change.kind==='clear')await client.clearThreadGoal(threadId)
    else await client.setThreadGoalStatus(threadId,{status:change.status})
    const after=await read()
    const ok=change.kind==='set'?after.goal?.objective===change.objective:
      change.kind==='clear'?after.goal===null:after.goal?.status===change.status
    return {status:ok?'ok':'unknown',goal:after.goal}
  }
  const createChat=async target=>{
    const {scope,runtime}=bridge
    // Desktop 26.1215 moved the shared creator. Resolve it before any write.
    const modern=compactNames&&!runtime.m.eYlV&&(runtime.m.A8df||hasChunk(632354))
    const creator=modern?await desktopModule('A8df',[992177,632354]):
      await desktopModule('eYlV',compactNames?[17382]:[355475,325804])
    const create=creator?.[names.create]
    if(typeof create!=='function'||modern&&
      !['additionalUserInput','turnTrigger','projectlessOutputDirectory'].every(key=>String(create).includes(key))){
      return {status:'unavailable'}
    }
    const result=await create({
      scope,target,
      prompt:params.text,additionalUserInput:params.images.map(url=>({type:'image',url})),
      model:params.selection?.model??null,thinking:params.selection?.effort??null,
      threadSource:'user',turnTrigger:'composer'
    })
    const created=result?.result
    if(result?.kind!=='creation'||created?.status!=='created')return {status:'unknown'}
    return {status:created.firstTurn?.status==='accepted'?'ok':'unknown',threadId:created.conversationId}
  }
  if(method==='createChat'&&params.kind==='createProjectlessChat'){
    return createChat({type:'projectless'})
  }
  if(['projects','removeProject','addProject','createChat'].includes(method)){
    const {scope,runtime}=bridge
    const mod=id=>runtime.c[id]?.exports
    const settings=mod('Wbxh'),atoms=mod('ndjw')
    const service=mod('GaA7')?.appServices?.projects
    const state=key=>queries?.getQueryState?.(['vscode','get-global-state',JSON.stringify({key})])
    const projects=()=>{
      const current=state('local-projects')
      if(current)return current.status==='success'?current.data?.value:undefined
      const ready=settings?.[names.projectState],roots=atoms?.[names.projects]
      if(ready&&roots&&scope.get(ready,'local-projects')?.status==='success')return scope.get(roots)
    }
    const saved=projects()
    if(!saved||typeof saved!=='object'||Array.isArray(saved))return {status:'unavailable'}
    const order=state('project-order')?.data?.value??settings?.[names.readState]?.(scope.get,'project-order')??[]
    const rows=await Promise.all(Object.entries(saved).map(async([id,p])=>{
      const name=p.name??'',rootPaths=p.rootPaths??[]
      const bytes=new TextEncoder().encode(JSON.stringify([id,name,rootPaths]))
      const hash=await crypto.subtle.digest('SHA-256',bytes)
      const revision=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
      return {id,name,rootPaths,revision:typeof service?.removeLocal==='function'?revision:undefined}
    }))
    if(method==='projects'){
      return {status:'ok',rows,order,...readPins()}
    }
    if(method==='addProject'){
      if(typeof service?.createLocal!=='function')return {status:'unavailable'}
      const result=await service.createLocal({name:params.name,sources:[params.root],appearance:null,setActive:false,initializeDefaultWorkspaceGitRepository:false})
      if(!result)return {status:'unavailable'}
      for(let i=0;i<30;i++){
        if(Object.hasOwn(projects()??{},result.projectId))return {status:'ok',projectId:result.projectId}
        await new Promise(done=>setTimeout(done,100))
      }
      return {status:'unknown'}
    }
    const target=rows.find(row=>row.id===params.id)
    if(!target?.revision||target.revision!==params.revision)return {status:'stale'}
    if(method==='createChat'){
      if(!target.rootPaths[0]||target.rootPaths[0]!==params.root)return {status:'stale'}
      return createChat({type:'project',projectId:target.id,rootPath:params.root,environment:{type:'local'}})
    }
    const removed=await service.removeLocal(target.id)
    if(!removed?.removedProject)return {status:'stale'}
    const selected=atoms?.[names.selected]?scope.get(atoms[names.selected]):undefined
    if(selected?.type==='local'&&selected.projectId===target.id)mod('gBBC')?.[names.select]?.(scope,null)
    for(let i=0;i<20;i++){
      const current=projects()
      if(current&&!Object.hasOwn(current,target.id))return {status:'ok'}
      await new Promise(done=>setTimeout(done,100))
    }
    return {status:'unknown'}
  }
  if(method==='rename'){
    const {threadId,title,previous}=params
    const read=async()=>(await client.sendRequest('thread/read',{threadId,includeTurns:false})).thread
    const current=await read()
    if(current.name&&current.name!==previous)return {status:'stale'}
    const c=await client.getConversation(threadId)
    if(c?.title&&c.title!==previous)return {status:'stale'}
    const ok=await client.setThreadTitle(threadId,title,{source:'manual',requireAcknowledgement:true,...(c?{expectedTitle:c.title}:{})})
    const after=await read()
    return {status:after.name===title?'ok':ok===false?'stale':'unknown'}
  }
  if(method==='compact'||method==='compactStatus'){
    const {threadId}=params
    const last=async()=>(await client.sendRequest('thread/turns/list',{threadId,sortDirection:'desc',itemsView:'summary',limit:1})).data[0]
    const completedItem=async turn=>{
      if(turn?.status!=='completed')return
      const finished=i=>i?.type==='contextCompaction'&&i.completed!==false
      const marker=turn.items?.find(finished)
      if(marker)return marker
      const items=(await client.sendRequest('thread/items/list',{threadId,sortDirection:'desc',limit:8})).data
      return items.find(x=>x.turnId===turn.id&&finished(x.item))?.item
    }
    let c=await client.getConversation(threadId)
    if(method==='compact'){
      const t=(await client.sendRequest('thread/read',{threadId,includeTurns:false})).thread
      if(t.status?.type==='active')return {status:'busy'}
      if(!await client.hasLocalHistorySubscription(threadId)){
        if(params.auto)return {status:'unavailable'}
        const attached=await client.resumeConversation({conversationId:threadId,model:null,reasoningEffort:null,workspaceRoots:[t.cwd],collaborationMode:c?.latestCollaborationMode??null,intent:'view'})
        if(attached?.status!=='ready'||!await client.hasLocalHistorySubscription(threadId))return {status:'unavailable'}
      }
      c=await client.getConversation(threadId)
      const turn=await last()
      if(turn?.id!==params.turnId)return {status:'stale'}
      if(turn.status==='inProgress')return {status:'busy'}
      if(await completedItem(turn))return {status:'ok',alreadyCompacted:true}
      if(params.auto){
        const {unit,threshold,seconds}=params.auto
        if(!turn.completedAt||turn.completedAt*1000+seconds*1000>Date.now()||turn.status!=='completed'||
          !turn.items?.some(i=>i.type==='userMessage')||turn.items.some(i=>i.type==='contextCompaction'))return {status:'stale'}
        const queue=await client.sendRequest('thread/queue/list',{threadId})
        if(!Array.isArray(queue.data)||queue.data.length)return {status:'busy'}
        const fresh=(await client.sendRequest('thread/read',{threadId,includeTurns:false})).thread
        c=await client.getConversation(threadId)
        if(fresh.status?.type!=='idle'||fresh.archived||fresh.updatedAt!==t.updatedAt||fresh.cwd!==t.cwd||
           !Array.isArray(c?.requests)||c.requests.length)return {status:'busy'}
        const used=c.latestTokenUsageInfo?.last?.totalTokens,limit=c.latestTokenUsageInfo?.modelContextWindow
        if(!Number.isSafeInteger(used)||used<=0||(unit==='tokens'?used<threshold:
          !Number.isSafeInteger(limit)||limit<=0||used*100<limit*threshold))return {status:'unavailable'}
      }
      const current=await last()
      if(current?.id!==turn.id||current.status!==turn.status)return {status:'stale'}
      if(current.status==='completed'&&current.items?.some(i=>i.type==='contextCompaction'&&i.completed!==false))return {status:'ok',alreadyCompacted:true}
      const before=c?.latestTokenUsageInfo?.last?.totalTokens
      await client.compactThread(threadId)
      return {status:'ok',before}
    }
    const turn=await last()
    const item=await completedItem(turn)
    return {turnId:turn?.id,state:turn?.status,itemId:item?.id,used:c?.latestTokenUsageInfo?.last?.totalTokens}
  }
`
