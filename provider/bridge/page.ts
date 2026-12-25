export const resolveDesktop = String.raw`(async function nativeClient() {
  for (const script of document.scripts) {
    if (!/^app:\/\/-\/assets\/\d+\.[a-f\d]+\.js$/.test(script.src)) continue
    const runtime = (await import(script.src)).__webpack_require__
    const managers = ['Dgwo', 'tR6j'].filter(id =>
      runtime?.c?.[id]?.exports?.p && String(runtime.m?.[id]).includes('AppServerManager RPC is unavailable'))
    if (managers.length !== 1) continue
    const managerId = managers[0]
    const atom = runtime.c[managerId].exports.p

    const stack = [window.__codexRoot?._internalRoot?.current]
    for (let count = 0; stack.length && count < 4096; count++) {
      const fiber = stack.pop()
      if (!fiber) continue
      stack.push(fiber.sibling, fiber.child)
      let hook = fiber.memoizedState
      for (let i = 0; hook && i < 96; i++, hook = hook.next) {
        const value = hook.memoizedState
        const scope = Array.isArray(value) ? value[0] : value?.current ?? value
        if (!scope?.node || typeof scope.get !== 'function') continue
        let manager
        try {
          manager = scope.get(atom)
        } catch {
          continue
        }
        if (typeof manager?.forHost === 'function') {
          const client = manager.forHost('local')
          if (typeof client?.sendRequest === 'function') return {client,queries:scope.queryClient,scope,runtime,managerId}
        }
      }
    }
  }
  throw new Error('The native Desktop connection is unavailable in this window or build.')
})`;

export const invokeDesktop = `async function(bridge, method, params) {
  const {client,queries}=bridge
  const modules=bridge.runtime?.c
  // Select one known Desktop module family. Never retry a write with a different family.
  const desktop1218=bridge.managerId==='tR6j'
  const desktopIds=desktop1218?
    {state:'UDwz',projects:'wEbs',services:'J3me',pins:'Iyi6'}:
    {state:'Wbxh',projects:'ndjw',services:'GaA7',pins:'TjTj'}
  const compactNames=desktop1218||!!modules?.ndjw?.exports?.G && !!modules?.Wbxh?.exports?.M &&
    typeof modules?.Wbxh?.exports?.F==='function' && !modules.ndjw.exports.Gv
  const names=compactNames?
    {projectState:'M',projects:'G',readState:'F',create:'N',pins:'S'}:
    {projectState:'Mo',projects:'Gv',readState:'F6',create:'Nw',pins:'S6'}
  // Only use chunk numbers present in this build's own asset map.
  const hasChunk=id=>{
    const path=bridge.runtime?.u?.(id)
    return typeof path==='string'&&path.startsWith('assets/async/'+id+'.')&&/^assets\\/async\\/\\d+\\.[a-f0-9]+\\.js$/.test(path)
  }
  const desktopModule=async(id,chunks)=>{
    const runtime=bridge.runtime
    if(!runtime?.m?.[id]&&typeof runtime?.e==='function'){
      for(const chunk of chunks){
        if(runtime.u&&!hasChunk(chunk))continue
        await runtime.e(chunk).catch(()=>{})
        if(runtime.m[id])break
      }
    }
    return runtime?.m?.[id]?runtime(id):undefined
  }
  const pinModule=id=>bridge.runtime?.c?.[id]?.exports
  const localPins=data=>data?.threadIdsByHostId==null?data?.threadIds:data.threadIdsByHostId.local??[]
  const pinnedTabs=()=>{
    const tabs=pinModule(desktopIds.pins)
    const visible=tabs?.[names.pins]
    if(!visible)return
    return bridge.scope.get(visible).filter(t=>t.hostId==='local'&&t.tabKind==='local-side-chat'&&
      typeof t.tabId==='string'&&t.tabId.startsWith('sidechat:'))
  }
  const readPins=()=>{
    const ids=localPins(queries?.getQueryData?.(['vscode','list-pinned-threads']))
    const pinnedThreadIds=Array.isArray(ids)?ids.filter(id=>typeof id==='string'):undefined
    try{
      const pinnedSides=pinnedTabs()?.map(t=>({id:t.tabId.slice(9),parent:t.threadId,title:t.title}))
      return {pinnedThreadIds,pinnedSides}
    }catch{return {pinnedThreadIds}}
  }
  if(method==='thread/loaded/list'){
    try {
      const {data,nextCursor}=await client.sendRequest(method,params)
      const sides=[]
      for(const id of data){
        const c=await Promise.resolve().then(()=>client.getConversation(id)).catch(()=>null)
        if(c?.sideConversation&&c.attachedToThreadId)sides.push({id,parent:c.attachedToThreadId})
      }
      return {data,nextCursor,sides}
    }catch{return {data:[]}}
  }
  const createChat=async target=>{
    const {scope,runtime}=bridge
    // Desktop 26.1215 moved the shared creator. Resolve it before any write.
    const modern=desktop1218||compactNames&&!runtime.m.eYlV&&(runtime.m.A8df||hasChunk(632354))
    const creator=desktop1218?await desktopModule('efTH',[]):
      modern?await desktopModule('A8df',[992177,632354]):
      await desktopModule('eYlV',compactNames?[17382]:[355475,325804])
    const create=creator?.[names.create]
    if(typeof create!=='function'||modern&&
      !['additionalUserInput','turnTrigger','projectlessOutputDirectory'].every(key=>String(create).includes(key))){
      return {status:'unavailable'}
    }
    const result=await create({
      scope,target,
      prompt:params.text,additionalUserInput:[],
      model:null,thinking:null,
      threadSource:'user',turnTrigger:'composer'
    })
    const created=result?.result
    if(result?.kind!=='creation'||created?.status!=='created')return {status:'unknown'}
    return {status:created.firstTurn?.status==='accepted'?'ok':'unknown',threadId:created.conversationId}
  }
  if(method==='createChat'&&params.kind==='createProjectlessChat'){
    return createChat({type:'projectless'})
  }
  if(['projects','createChat'].includes(method)){
    const {scope,runtime}=bridge
    const mod=id=>runtime.c[id]?.exports
    const settings=mod(desktopIds.state),atoms=mod(desktopIds.projects)
    const service=mod(desktopIds.services)?.appServices?.projects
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
    const target=rows.find(row=>row.id===params.id)
    if(!target?.revision||target.revision!==params.revision)return {status:'stale'}
    if(method==='createChat'){
      if(!target.rootPaths[0]||target.rootPaths[0]!==params.root)return {status:'stale'}
      return createChat({type:'project',projectId:target.id,rootPath:params.root,environment:{type:'local'}})
    }
  }
  if(method==='thread/items/list'){
    let limit=params.limit
    let result=await client.sendRequest(method,{...params,limit})
    const conversation=await Promise.resolve().then(()=>client.getConversation(params.threadId)).catch(()=>null)
    const info=conversation?.latestTokenUsageInfo
    const counts=value=>value?Object.fromEntries(['inputTokens','cachedInputTokens','cacheWriteInputTokens','outputTokens','reasoningOutputTokens','totalTokens'].filter(k=>Number.isSafeInteger(value[k])&&value[k]>=0).map(k=>[k,value[k]])):undefined
    const details={usage:info?{last:counts(info.last),total:counts(info.total)}:undefined}
    const entities=conversation?.turnHistory?.entitiesByKey
    const turns=entities instanceof Map?[...entities.values()]:Object.values(entities??{})
    const live=new Map()
    for(const turn of turns)for(const item of turn.items??[]){
      if(item.type==='agentMessage'&&typeof item.text==='string')live.set(turn.turnId+'/'+item.id,item)
    }
    const presentation={details,model:conversation?.latestModel,used:info?.last?.totalTokens,spent:info?.total?.totalTokens,limit:info?.modelContextWindow}
    const replyRow=(turnId,item)=>({turnId,startedAtMs:item.startedAtMs,item:{
      type:item.type,id:item.id,text:item.text,phase:item.phase,delivery:item.delivery
    }})
    // History may omit an interrupted reply or record its completion after the steer.
    function restoreBeforeSteers(data){
      for(const row of data.slice().reverse()){
        if(row.item?.type!=='userMessage'||!row.item.id)continue
        const turn=turns.find(t=>t.turnId===row.turnId)
        const items=turn?.items
        if(!Array.isArray(items))continue
        const at=items.findIndex(i=>i.type==='userMessage'?i.id===row.item.id:
          i.type==='steeringUserMessage'&&i.status==='accepted'&&(
            i.serverUserMessageId?i.serverUserMessageId===row.item.id:
            row.item.clientId&&row.item.clientId===i.clientUserMessageId))
        let anchor=row
        for(let i=at-1;i>=0;i--){
          const item=items[i]
          if(!item.id||!['agentMessage','commandExecution'].includes(item.type)||item.delivery==='async')break
          const index=data.findIndex(r=>r.turnId===row.turnId&&r.item?.id===item.id)
          if(index>data.indexOf(anchor))break
          let prior
          if(index>=0){
            if(data[index].item.type!==item.type)break
            prior=data.splice(index,1)[0]
          }else if(item.type==='agentMessage'&&typeof item.text==='string'&&item.text){
            prior=replyRow(row.turnId,item)
          }else break
          data.splice(data.indexOf(anchor)+1,0,prior)
          anchor=prior
        }
      }
    }
    for(;;){
      const nextCursor=result.nextCursor,data=[]
      for(const row of result.data){
        const item=row.item
        const fresh=live.get(row.turnId+'/'+item?.id)
        if(item?.type==='agentMessage'){
          const text=fresh?.text?.length>item.text?.length&&fresh.text.startsWith(item.text)?fresh.text:item.text
          data.push(replyRow(row.turnId,{...item,text}))
        }else if(item?.type==='userMessage'){
          const content=(item.content??[]).map(p=>p.type==='text'?{type:'text',text:p.text}:{type:'attachment'})
          data.push({turnId:row.turnId,item:{type:'userMessage',id:item.id,clientId:item.clientId,content}})
        }else if(item?.type==='commandExecution'){
          data.push({turnId:row.turnId,item:{type:item.type,id:item.id}})
        }
      }
      restoreBeforeSteers(data)
      // Append only the contiguous live reply after the exact persisted tail of this turn.
      if(!params.cursor&&data.length){
        const head=data[0]
        const turn=turns.find(t=>t.turnId===head.turnId&&t.status==='inProgress')
        const at=turn?.items?.findIndex(i=>i.id===head.item.id)??-1
        if(at>=0)for(const item of turn.items.slice(at+1)){
          if(item.type!=='agentMessage'||!item.id||!item.text||data.some(r=>r.turnId===turn.turnId&&r.item.id===item.id))break
          data.unshift(replyRow(turn.turnId,item))
        }
      }
      if(new TextEncoder().encode(JSON.stringify(data)).length<=700000)return {data,nextCursor,presentation}
      if(limit===1||data.length<=1){
        const bounded=JSON.stringify(data,(_,v)=>typeof v==='string'&&v.length>32000?v.slice(0,32000)+'…':v)
        return {data:bounded.length<200000?JSON.parse(bounded):[],nextCursor,presentation,partial:true}
      }
      limit=Math.max(1,Math.floor(limit/2))
      result=await client.sendRequest(method,{...params,limit})
    }
  }
  if(!['turn/start','thread/list','thread/read','thread/resume'].includes(method))throw Error('Unsupported operation')
  if(method==='turn/start'){
    const c=await client.getConversation(params.threadId)
    if(c?.latestCollaborationMode?.mode==='plan'){
      params={...params,collaborationMode:c.latestCollaborationMode}
    }
    if(c?.latestThreadSettings?.serviceTier&&c.latestThreadSettings.serviceTier!=='default'){
      params={...params,serviceTier:c.latestThreadSettings.serviceTier}
    }
  }
  const result = await client.sendRequest(method, params)
  function summary(thread) {
    return { id:thread.id, cwd:thread.cwd, parentThreadId:thread.parentThreadId,attachedToThreadId:thread.attachedToThreadId,forkedFromId:thread.forkedFromId,ephemeral:thread.ephemeral,
      archived:thread.archived, source:thread.source, status:thread.status, updatedAt:thread.updatedAt, model:thread.model, effort:thread.reasoningEffort, modelProvider:thread.modelProvider,name:thread.name }
  }
  switch (method) {
    case 'thread/list': return {data:result.data.map(summary),nextCursor:result.nextCursor}
    case 'thread/read':
    case 'thread/resume': return {thread:summary(result.thread)}
    case 'turn/start': return {turn:{id:result.turn.id,status:result.turn.status}}
  }
}`;
