import { desktopDetails } from './local-codex-page-details'
import { desktopWatch } from './local-codex-page-watch'
import { desktopRewind } from './local-codex-page-rewind'
import { desktopImages } from './local-codex-page-images'
import { desktopQuotaRead } from './local-codex-page-quota'
import { desktopTurn } from './local-codex-page-turn'
import { desktopActions } from './local-codex-page-actions'
import { desktopExports } from './local-codex-page-exports'
// Desktop 26.1201.5006. The page only receives fixed operations and structured arguments.
export const resolveDesktop = String.raw`(async function nativeClient() {
  for (const script of document.scripts) {
    if (!/\/assets\/\d+\.[a-f\d]+\.js$/.test(script.src)) continue
    const runtime = (await import(script.src)).__webpack_require__
    const atom = runtime?.c?.Dgwo?.exports?.p
    if (!atom || !String(runtime.m.Dgwo).includes('AppServerManager RPC is unavailable')) continue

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
          if (typeof client?.sendRequest === 'function') return {client,queries:scope.queryClient,scope,runtime}
        }
      }
    }
  }
  throw new Error('The native Desktop connection is unavailable in this window or build.')
})`

export const invokeDesktop = `async function(bridge, method, params) {
  const {client,queries}=bridge
  ${desktopExports}
  const turnSettings=c=>{
    if(!c)return undefined
    const current=c.latestThreadSettings
    return {interactionMode:c.latestCollaborationMode?.mode,serviceTier:current?.serviceTier??'default',
      personality:current?.personality??'none'}
  }
  ${desktopWatch}
  ${desktopRewind}
  ${desktopDetails}
  ${desktopQuotaRead}
  ${desktopActions}
  if(method==='historyOutline'){
    const result=await client.sendRequest('thread/items/list',{threadId:params.threadId,cursor:params.cursor,sortDirection:'desc',limit:100})
    const data=result.data.filter(row=>row.item?.type==='userMessage').map(({turnId,item,startedAtMs})=>{
      const content=item.content??[]
      const text=content.filter(part=>part.type==='text').map(part=>part.text).join(' ').slice(0,1024)
      return {turnId,startedAtMs,hasImages:content.some(part=>part.type==='image'||part.type==='localImage'),item:{type:'userMessage',id:item.id,content:[{type:'text',text,text_elements:[]}]}}
    })
    return {data,nextCursor:result.nextCursor}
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
    return {models}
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
      const settings=turnSettings(await client.getConversation(threadId))
      return {ok:!!applied&&settings?.[option]===value,model,effort,settings}
    }
    const change={model,...(effort?{effort}:{})}
    if(conversation){
      if((conversation.latestModel??null)!==previousModel||(conversation.latestReasoningEffort??null)!==previousEffort)return {ok:false}
      const applied=await client.updateThreadSettingsForNextTurn(threadId,change,{ifModelEquals:conversation.latestModel,ifEffortEquals:conversation.latestReasoningEffort})
      if(!applied)return {ok:false}
    }else{
      await client.sendRequest('thread/settings/update',{threadId,...change})
    }
    const after=await read()
    return {ok:after.id===threadId&&after.model===model&&(!effort||after.reasoningEffort===effort),model:after.model,effort:after.reasoningEffort??null}
  }
  if (method === 'suggestion') {
    const matches = queries?.getQueryCache()?.findAll({
      queryKey:['cumberbatch'],
      predicate: ({queryKey}) => {
        const target=queryKey[3]
        return target?.hostId==='local' && target.threadId===params.threadId && target.latestTurnId===params.turnId
      }
    })
    const state=matches?.map(q=>q.state).filter(s=>s.status==='success'&&!s.isInvalidated&&s.data?.sourceTurnId===params.turnId).sort((a,b)=>b.dataUpdatedAt-a.dataUpdatedAt)[0]
    const text=state?.status==='success' && !state.isInvalidated && state.data?.sourceTurnId===params.turnId ? state.data.text : null
    return {text:typeof text==='string' && text.length<=1000 ? text : null}
  }
  if (method === 'requests' || method === 'answer' || method === 'option' || method === 'decision') {
    const conversation = await client.getConversation(params.threadId)
    const requests = (conversation?.requests ?? []).filter(request =>
      ['item/tool/requestUserInput', 'item/tool/requestOptionPicker', 'item/commandExecution/requestApproval',
        'item/fileChange/requestApproval','mcpServer/elicitation/request'].includes(request.method) &&
      request.params?.threadId === params.threadId && request.params?.turnId === params.turnId).map(request=>{
        const p=request.params
        if(!p.itemId||!['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(request.method))return request
        const entities=conversation?.turnHistory?.entitiesByKey
        const turns=entities instanceof Map?[...entities.values()]:Object.values(entities??{})
        const item=turns.find(t=>t.turnId===params.turnId)?.items?.find(i=>i.id===p.itemId)
        if(!item)return request
        if(item.type==='fileChange'&&!p.changes&&item.changes){
          return {...request,params:{...p,changes:item.changes}}
        }
        if(item.type==='commandExecution'&&!p.command&&item.command){
          return {...request,params:{...p,command:item.command,cwd:p.cwd??item.cwd}}
        }
        return request
      })
    if (method === 'requests') return { requests }
    if(method==='decision'){
      const {threadId,requestId,expected,response}=params
      const request=requests.find(r=>r.id===requestId)
      if(!request||JSON.stringify([request.method,request.params])!==expected)return {dispatched:false}
      if(request.method==='mcpServer/elicitation/request'){
        if(!['accept','cancel'].includes(response.action))return {dispatched:false}
        await client.replyWithMcpServerElicitationResponse(threadId,requestId,response)
      }else{
        if(!['accept','decline'].includes(response))return {dispatched:false}
        if(request.method==='item/commandExecution/requestApproval')
          await client.replyWithCommandExecutionApprovalDecision(threadId,requestId,response)
        else if(request.method==='item/fileChange/requestApproval')
          await client.replyWithFileChangeApprovalDecision(threadId,requestId,response)
        else return {dispatched:false}
      }
      return {dispatched:true}
    }
    const expected = method === 'answer' ? 'item/tool/requestUserInput' : 'item/tool/requestOptionPicker'
    if (!requests.some(request => request.id === params.requestId && request.method === expected))
      return { dispatched: false }
    if (method === 'answer')
      await client.replyWithUserInputResponse(params.threadId, params.requestId, params.response)
    else
      await client.replyWithOptionPickerResponse(params.threadId, params.requestId, params.response)
    return { dispatched: true }
  }
  if (['thread/queue/list','promote','edit','draft','delete'].includes(method)) {
    const {threadId,turnId,messageId,revision}=params
    const rpc=(name,args={})=>client.sendRequest(name,{threadId,...args})
    const list=async()=> {
      const {data}=await rpc('thread/queue/list')
      return data.slice(0,64).filter(row=>!row.threadId||row.threadId===threadId)
    }
    async function version(row) {
      if(!row?.id||!Array.isArray(row.input))return undefined
      const bytes=new TextEncoder().encode(JSON.stringify([threadId,row.id,row.clientUserMessageId,row.input,row.responsesapiClientMetadata]))
      const hash=await crypto.subtle.digest('SHA-256',bytes)
      return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
    }
    function editable(row){
      const parts=row.input.filter(p=>p.type==='text')
      if(!parts.length&&row.input.some(p=>p.type==='image'||p.type==='localImage'))return ''
      return parts.length===1&&typeof parts[0].text==='string'&&parts[0].text.length<=131072&&!parts[0].text_elements?.length&&!parts[0].textElements?.length?parts[0].text:undefined
    }
    function steerable(row){
      return !!row.clientUserMessageId&&!!row.input.length&&row.input.every(p=>p.type==='text'?typeof p.text==='string':p.type==='image'&&typeof p.url==='string'&&p.url.startsWith('data:image/'))
    }
    if (method==='thread/queue/list') {
      const rows=await list()
      return {data:await Promise.all(rows.map(async row=>({
        messageId:row.id,revision:await version(row),editable:editable(row)!==undefined,steerable:steerable(row),
        text:(row.input??[]).map(part=>part.type==='text'?part.text:part.type==='image'?'🖼️':'').join('\\n').trim().slice(0,4000)||'…'
      })))}
    }
    const find=async()=>{
      const row=(await list()).find(item=>item.id===messageId)
      return revision && await version(row)===revision ? row : null
    }
    if(method==='draft'){
      const row=await find()
      const text=row&&editable(row)
      return typeof text==='string'?{status:'ok',text}:{status:'stale'}
    }
    // Hold automatic queue consumption across the same two writes used by Desktop.
    const coordinator=await client.getTurnCoordinator()
    try {
      const hold=await coordinator.deferAutomaticTurns(threadId)
      try {
        const row=await find()
        if(!row)return {status:'stale'}
        if(method==='delete'){
          const result=await rpc('thread/queue/delete',{queuedSubmissionId:messageId})
          return {status:result.deleted===true?'ok':'unknown'}
        }
        if(method==='edit'){
          if(editable(row)===undefined||!params.text.trim())return {status:'unavailable'}
          const input=row.input.map(p=>p.type==='text'?{...p,text:params.text}:p)
          if(!input.some(p=>p.type==='text'))input.push({type:'text',text:params.text,text_elements:[]})
          const {queuedSubmission:q}=await rpc('thread/queue/update',{queuedSubmissionId:messageId,input,...(row.responsesapiClientMetadata?{responsesapiClientMetadata:row.responsesapiClientMetadata}:{})})
          return {status:q?.id===messageId&&q.input?.some(p=>p.type==='text'&&p.text===params.text)?'ok':'unknown'}
        }
        if(!steerable(row))return {status:'stale'}
        const ack=await rpc('turn/steer',{
          expectedTurnId:turnId,clientUserMessageId:row.clientUserMessageId,input:row.input,
          ...(row.responsesapiClientMetadata ? {responsesapiClientMetadata:row.responsesapiClientMetadata} : {})
        })
        if(ack.turnId!==turnId || !await find())return {status:'unknown'}
        const removed=await rpc('thread/queue/delete',{queuedSubmissionId:messageId})
        return {status:removed.deleted===true?'steered':'unknown'}
      } finally { hold?.[Symbol.dispose]?.() }
    } finally { coordinator[Symbol.dispose]?.() }
  }
  ${desktopImages}
  ${desktopTurn}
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
    case 'turn/steer': return {turnId:result.turnId}
    case 'turn/interrupt': return {}
    case 'thread/queue/add': {
      const q=result.queuedSubmission
      const matchesInput=q?.input?.length===params.input.length && params.input.every((p,i)=>{
        const saved=q.input[i]
        return saved?.type===p.type && (p.type==='image'?saved.url===p.url:saved.text===p.text)
      })
      return {queuedSubmission:{id:q?.id,threadId:q?.threadId,clientUserMessageId:q?.clientUserMessageId,matchesInput}}
    }
  }
}`
