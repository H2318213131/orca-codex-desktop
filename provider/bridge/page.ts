import { desktopPermissions } from "./permissions.ts";
import { desktopMcpStatus } from "./mcp.ts";
import { desktopTurn } from "./page-turn.ts";
import { desktopWatch } from "./page-watch.ts";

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
  ${desktopWatch}
  ${desktopPermissions}
  ${desktopMcpStatus}
  ${desktopTurn}
  const desktopIds=desktop1218?
    {state:'UDwz',projects:'wEbs',services:'J3me',pins:'Iyi6',routes:'warl',resolve:'nQsk'}:
    {state:'Wbxh',projects:'ndjw',services:'GaA7',pins:'TjTj',routes:'V3rO',resolve:'q77y'}
  const compactNames=desktop1218||!!modules?.ndjw?.exports?.G && !!modules?.Wbxh?.exports?.M &&
    typeof modules?.Wbxh?.exports?.F==='function' && !modules.ndjw.exports.Gv
  const names=compactNames?
    {projectState:'M',projects:'G',readState:'F',create:'N',pins:'S',pin:'e',unpin:'x',binding:'i'}:
    {projectState:'Mo',projects:'Gv',readState:'F6',create:'Nw',pins:'S6',pin:'NT',unpin:'xm',binding:'iB'}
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
  const localThreadPath=id=>compactNames?'/local/'+id:modules?.meUz?.exports?._RT?.(id)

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
  if(method==='pin'){
    const {scope}=bridge
    const {threadId,pinned,parent,title}=params
    const unavailable={status:'unavailable'},ok={status:'ok'},unknown={status:'unknown'}
    if(parent){
      const tabs=pinModule(desktopIds.pins),routes=pinModule(desktopIds.routes)
      const tabId='sidechat:'+threadId
      const existing=pinnedTabs()
      if(!existing||!tabs[names.unpin]||!tabs[names.pin])return unavailable
      const match=t=>t.threadId===parent&&t.tabId===tabId
      const prior=existing.find(match)
      if(!!prior===pinned)return ok
      if(!pinned){
        tabs[names.unpin](scope,prior.id)
      }else{
        if(!routes?.getThreadScopeRouteId||!routes[names.binding])return unavailable
        const route=routes.getThreadScopeRouteId({routeKind:'local-thread',conversationId:parent})
        const clientThreadId=scope.get(routes[names.binding],route)
        const routePath=localThreadPath(parent)
        if(typeof clientThreadId!=='string'||!clientThreadId||clientThreadId===parent||
           routePath!=='/local/'+parent)return unavailable
        const id=JSON.stringify([null,'local',clientThreadId,tabId])
        const order=Math.max(0,...scope.get(tabs[names.pins]).map(t=>t.order))+1
        const value={id,accountId:null,hostId:'local',threadId:parent,clientThreadId,tabId,
          tabKind:'local-side-chat',title,routePath,routeSearch:'',order}
        tabs[names.pin](scope,{[id]:{value}})
      }
      return pinnedTabs()?.some(match)===pinned?ok:unknown
    }
    const toggle=desktop1218?pinModule('Qjx9')?.b:pinModule('sq4L')?.L
    const service=pinModule(desktopIds.services)?.appServices?.pinnedThreads
    const resolve=pinModule(desktopIds.resolve)?.P
    if(!toggle||!service?.list||!resolve)return unavailable
    const read=async()=>localPins(await resolve(service.list({hostId:'local',useAppServerPins:true})))
    const ids=await read()
    if(!Array.isArray(ids))return unavailable
    if(ids.includes(threadId)!==pinned){
      const changed=await toggle(scope,threadId,pinned,undefined,desktop1218?{pinHostId:'local'}:{hostId:'local'})
      if(changed===false)return unavailable
      if((await read())?.includes(threadId)!==pinned)return unknown
    }
    if(readPins().pinnedThreadIds?.includes(threadId)!==pinned){
      await queries?.invalidateQueries?.({queryKey:['vscode','list-pinned-threads'],refetchType:'all'})
    }
    return readPins().pinnedThreadIds?.includes(threadId)===pinned?ok:unknown
  }

  if(method==='desktopQuota'){
    const value=await client.sendRequest('account/rateLimits/read',{})
    const window=w=>w&&({usedPercent:w.usedPercent,windowDurationMins:w.windowDurationMins,resetsAt:w.resetsAt})
    const pool=p=>p&&({
      limitId:p.limitId,limitName:p.limitName,normalModelSlug:p.normalModelSlug,planType:p.planType,
      primary:window(p.primary),secondary:window(p.secondary),
      individualLimit:p.individualLimit&&{remainingPercent:p.individualLimit.remainingPercent,resetsAt:p.individualLimit.resetsAt},
      credits:p.credits&&{hasCredits:p.credits.hasCredits,unlimited:p.credits.unlimited,balance:p.credits.balance},
      spendControlReached:p.spendControlReached,rateLimitReachedType:p.rateLimitReachedType
    })
    const grants=value.rateLimitResetCredits
    return {ordinaryUsageAllowed:value.ordinaryUsageAllowed,rateLimits:pool(value.rateLimits),
      pools:Object.entries(value.rateLimitsByLimitId??{}).map(([key,p])=>({...pool(p),limitId:p?.limitId??key})),
      rateLimitResetCredits:grants&&{availableCount:grants.availableCount,totalEarnedCount:grants.totalEarnedCount,nextExpiresAt:grants.nextExpiresAt,
        credits:grants.credits?.map(({status,resetType,grantedAt,expiresAt,title,description})=>({status,resetType,grantedAt,expiresAt,title,description}))}}
  }
  const turnSettings=c=>{
    if(!c)return undefined
    const current=c.latestThreadSettings
    return {interactionMode:c.latestCollaborationMode?.mode,serviceTier:current?.serviceTier??'default',
      personality:current?.personality??'none'}
  }
  if(method==='modelOptions'){
    const {threadId,modelProvider,currentModel,refresh,attachedToThreadId}=params
    const key=JSON.stringify([threadId,modelProvider,currentModel])
    const cached=bridge.models?.get(key)
    if(!refresh&&cached?.until>Date.now())return cached.value
    if(threadId){const listed=await client.sendRequest('thread/list',{currentAccountOnly:true,includedThreadIds:[threadId],attachedToThreadId,modelProviders:[],archived:false,limit:1})
    if(!listed.data.some(t=>t.id===threadId))return {models:[],restricted:true}}
    const modes=await client.sendRequest('collaborationMode/list',{}).then(r=>
      r.data.map(m=>m.mode).filter(m=>m==='default'||m==='plan')).catch(()=>[])
    async function catalog(provider){
      const models=[]
      let cursor=null
      const seen=new Set()
      do{
        const result=await client.sendRequest('model/list',{cursor,limit:100,includeHidden:false,...(provider?{modelProvider:provider}:{})})
        for(const m of result.data){
          if(m?.hidden||typeof m?.model!=='string'||!m.model.trim())continue
          const efforts=Array.isArray(m.supportedReasoningEfforts)?m.supportedReasoningEfforts.map(e=>typeof e==='string'?e:e?.reasoningEffort).filter(e=>typeof e==='string'&&e):[]
          const tiers=(m.serviceTiers?.length?m.serviceTiers:m.additionalSpeedTiers??[]).flatMap(t=>{
            if(typeof t==='string')return [{value:t,label:t}]
            return t?.id&&t.name?[{value:t.id,label:t.name,description:t.description??undefined}]:[]
          })
          models.push({model:m.model,label:m.displayName||m.model,efforts:[...new Set(efforts)],defaultEffort:m.defaultReasoningEffort||null,
            tiers,modes,supportsPersonality:m.supportsPersonality===true})
        }
        cursor=result.nextCursor
        if(seen.has(cursor))break
        seen.add(cursor)
      }while(cursor&&seen.size<6)
      return models
    }
    let models
    try{models=await catalog(modelProvider)}catch(error){
      if(!modelProvider||!currentModel)throw error
      models=[]
    }
    if(!models.length&&modelProvider&&currentModel){
      const defaults=await catalog()
      if(defaults.some(m=>m.model===currentModel))models=defaults
    }
    if(models.length){
      bridge.models??=new Map()
      if(bridge.models.size>=16)bridge.models.clear()
      bridge.models.set(key,{until:Date.now()+30000,value:{models}})
    }
    return {models,settings:threadId?turnSettings(await client.getConversation(threadId)):undefined}
  }
  if(method==='setModel'){
    const {threadId,model,effort,previousModel,previousEffort}=params
    const read=async()=>(await client.sendRequest('thread/read',{threadId,includeTurns:false})).thread
    let thread=await read()
    const matches=t=>t.id===threadId&&(t.model??null)===previousModel&&(t.reasoningEffort??null)===previousEffort
    if(!matches(thread))return {ok:false}
    if(thread.status?.type==='notLoaded'){
      thread=(await client.sendRequest('thread/resume',{threadId,excludeTurns:true})).thread
      if(!matches(thread))return {ok:false}
    }
    const conversation=await client.getConversation(threadId)
    if(params.settings){
      const option=Object.keys(params.settings)[0]
      const value=params.settings[option]
      if(!conversation||turnSettings(conversation)?.[option]!==params.previousValue)return {ok:false}
      const update=option==='interactionMode'?{collaborationMode:{mode:value,settings:{
        model,reasoning_effort:effort,developer_instructions:null
      }}}:{[option]:value}
      const applied=await client.updateThreadSettingsForNextTurn(threadId,update,{ifModelEquals:previousModel,ifEffortEquals:conversation.latestReasoningEffort})
      if(!applied)return {ok:false}
      for(const delay of [0,60,150,350,750]){
        if(delay)await new Promise(done=>setTimeout(done,delay))
        const live=await client.getConversation(threadId)
        const settings=turnSettings(live)
        if(!live||live.latestModel!==conversation.latestModel||live.cwd!==conversation.cwd)return {ok:false}
        if(settings?.[option]===value)return {ok:true,model,effort,settings}
        if(settings?.[option]!==params.previousValue)break
      }
      return {ok:false}
    }
    const change={model,...(effort?{effort}:{})}
    if(conversation){
      if((conversation.latestModel??null)!==previousModel||(conversation.latestReasoningEffort??null)!==previousEffort)return {ok:false}
      const applied=await client.updateThreadSettingsForNextTurn(threadId,change,{ifModelEquals:conversation.latestModel,ifEffortEquals:conversation.latestReasoningEffort})
      if(!applied)return {ok:false}
    }else{
      await client.sendRequest('thread/settings/update',{threadId,...change})
    }
    for(const delay of [0,60,150,350,750]){
      if(delay)await new Promise(done=>setTimeout(done,delay))
      const after=await read()
      if(after?.id!==threadId||after.cwd!==thread.cwd||after.archived)break
      if(after.model===model&&(!effort||after.reasoningEffort===effort))return {ok:true,model:after.model,effort:after.reasoningEffort??null}
      if(!matches(after))break
    }
    return {ok:false}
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
  if(method==='thread/loaded/list'){
    try {
      const {data,nextCursor}=await client.sendRequest(method,params)
      return {data,nextCursor}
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
    let scopeOnly=method==='projects'&&params.readingScopeOnly
    const saved=scopeOnly?{}:projects()
    if(!saved||typeof saved!=='object'||Array.isArray(saved)){
      if(method!=='projects'||!params.opening)return {status:'unavailable'}
      scopeOnly=true
    }
    const order=scopeOnly?[]:state('project-order')?.data?.value??settings?.[names.readState]?.(scope.get,'project-order')??[]
    const rows=await Promise.all(Object.entries(scopeOnly?{}:saved).map(async([id,p])=>{
      const name=p.name??'',rootPaths=p.rootPaths??[]
      if(method==='projects'&&params.opening)return {id,name,rootPaths}
      const bytes=new TextEncoder().encode(JSON.stringify([id,name,rootPaths]))
      const hash=await crypto.subtle.digest('SHA-256',bytes)
      const revision=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
      return {id,name,rootPaths,revision:typeof service?.removeLocal==='function'?revision:undefined}
    }))
    if(method==='projects'){
      const result=scopeOnly?{status:'ok'}:{status:'ok',rows,order,...readPins()}
      if(params.readingScope){
        const auth=mod('tIwb')
        try{
          const account=auth?.chatGptAuthenticatedAccountId$&&scope.get(auth.chatGptAuthenticatedAccountId$)
          const user=auth?.chatGptAuthenticatedUserId$&&scope.get(auth.chatGptAuthenticatedUserId$)
          if(typeof account==='string'&&account&&typeof user==='string'&&user){
            const bytes=new TextEncoder().encode(JSON.stringify(['orca-mobile-reading-v1',account,user]))
            const hash=await crypto.subtle.digest('SHA-256',bytes)
            if(account===scope.get(auth.chatGptAuthenticatedAccountId$)&&user===scope.get(auth.chatGptAuthenticatedUserId$)){
              result.readingScope=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
            }
          }
        }catch{}
      }
      return result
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
    if(conversation?.threadId&&conversation.threadId!==params.threadId||conversation?.hostId&&conversation.hostId!=='local')throw Error('Changed thread')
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
  const officialRoot=t=>desktop1218&&t&&typeof t.id==='string'&&typeof t.cwd==='string'&&t.cwd&&
    !t.ephemeral&&!t.parentThreadId&&!t.attachedToThreadId&&['cli','vscode','appServer'].includes(t.source)&&
    (t.threadSource==null||t.threadSource==='user')&&t.threadAccess!=='shared'&&
    !['codex_cloud','codex_work_cca'].includes(t.originator)
  const officialState=(t,state)=>{
    if(!officialRoot(t)||t.archived||!state||typeof state.revision!=='string'||
       !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(state.revision)||
       !(state.firstUnread===null||['threadStart','turn'].includes(state.firstUnread?.type)))return
    return {unread:state.firstUnread!=null,revision:state.revision}
  }
  let peekListState
  if(method==='thread/list'&&params.checkPendingAsync===true){
    const {checkPendingAsync,...query}=params
    params=query
    peekListState=modules?.QyeS?.exports?.V
  }
  const result = await client.sendRequest(method, params)
  // Peek at already-loaded rows only. Reading the listState atom for every thread could subscribe.
  const listRow=t=>{
    const row={...summary(t),officialRead:officialState(t,result.readStates?.[t.id])}
    if(typeof peekListState!=='function'||!bridge.scope||!officialRoot(t)||t.archived||t.access||
      t.threadAccess==='restricted'||t.status?.type==='active'||t.updatedAt*1000>Date.now()-60000||
      !params.includedThreadIds?.includes(t.id))return row
    try{
      const state=peekListState(bridge.scope,{hostId:'local',threadId:t.id})
      const index=state?.unansweredAsyncQuestions
      if(state?.latestTurnStatus==='completed'&&index?.status==='completed'&&index.turnId&&
        state.latestTurnId===index.turnId&&(!index.threadId||index.threadId===t.id)&&
        (!index.hostId||index.hostId==='local')&&Array.isArray(index.questionIds)&&
        index.questionIds.length&&index.questionIds.length<=4096)row.hasPendingAsync=true
    }catch{}
    return row
  }
  function summary(thread) {
    return { id:thread.id, cwd:thread.cwd, parentThreadId:thread.parentThreadId,attachedToThreadId:thread.attachedToThreadId,forkedFromId:thread.forkedFromId,ephemeral:thread.ephemeral,
      ...(thread.access||thread.threadAccess==='restricted'||thread.threadAccess==='shared'?{access:'restricted'}:{}),
      archived:thread.archived, source:thread.source, status:thread.status, updatedAt:thread.updatedAt, model:thread.model, effort:thread.reasoningEffort, modelProvider:thread.modelProvider,name:thread.name }
  }
  switch (method) {
    case 'thread/list': return {data:result.data.map(listRow),nextCursor:result.nextCursor}
    case 'thread/read': return {thread:{...summary(result.thread),officialRead:officialState(result.thread,result.readState),threadSource:result.thread.threadSource}}
    case 'thread/resume': return {thread:summary(result.thread)}
    case 'turn/start': return {turn:{id:result.turn.id,status:result.turn.status}}
  }
}`;
