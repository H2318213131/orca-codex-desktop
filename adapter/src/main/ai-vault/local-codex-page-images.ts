// Keep original bytes inside Desktop until a visible image asks for bounded slices.
export const desktopImages = `
  if(method==='thread/items/list'||method==='imageOriginal'){
    bridge.originals??=new Map()
    const cache=bridge.originals
    function keep(key,data){
      cache.delete(key)
      cache.set(key,data)
      let size=0
      for(const [id,value] of [...cache].reverse()){
        size+=value.length
        if(size>48*1024*1024)cache.delete(id)
      }
    }
    async function register(value){
      if(typeof value!=='string')return null
      const data=value.replace(/^data:image\\/(?:png|jpeg|webp|gif);base64,/i,'').replace(/\\s/g,'')
      if(!data||data.length>24*1024*1024||!(/^[a-zA-Z0-9+/]+=*$/.test(data)))return null
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
      const digest=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
      keep(digest,data)
      return digest
    }
    if(method==='imageOriginal'){
      const {source,offset,key,threadId}=params
      const cacheKey=source.digest??key
      let data=cache.get(cacheKey)
      if(!data&&source.path){
        data=(await client.sendRequest('fs/readFile',{path:source.path})).dataBase64
        if(typeof data!=='string'||data.length>24*1024*1024)throw Error('Image unavailable')
        keep(cacheKey,data)
      }
      if(!data&&source.digest){
        let cursor=source.cursor
        for(let i=0;i<64;i++){
          const page=await client.sendRequest('thread/items/list',{threadId,sortDirection:'desc',limit:60,cursor})
          const item=page.data.find(row=>row.turnId===source.turnId&&row.item.id===source.itemId)?.item
          if(item){
            const value=source.index===null?item.result:item.content?.[source.index]?.url
            if(await register(value)===source.digest)data=cache.get(source.digest)
            break
          }
          if(!page.nextCursor||page.nextCursor===cursor)break
          cursor=page.nextCursor
        }
      }
      if(!data)throw Error('Image unavailable')
      return {data:data.slice(offset,offset+384*1024),total:data.length,header:data.slice(0,64)}
    }
    let limit=params.limit
    let result=await client.sendRequest(method,{...params,limit})
    const conversation=await Promise.resolve().then(()=>client.getConversation(params.threadId)).catch(()=>null)
    const info=conversation?.latestTokenUsageInfo
    const counts=value=>value?Object.fromEntries(['inputTokens','cachedInputTokens','cacheWriteInputTokens','outputTokens','reasoningOutputTokens','totalTokens'].filter(k=>Number.isSafeInteger(value[k])&&value[k]>=0).map(k=>[k,value[k]])):undefined
    const details={usage:info?{last:counts(info.last),total:counts(info.total)}:undefined}
    const entities=conversation?.turnHistory?.entitiesByKey
    const turns=entities instanceof Map?[...entities.values()]:Object.values(entities??{})
    const tasks=new Map()
    const live=new Map()
    for(const turn of turns){
      for(const item of turn.items??[]){
        if(item.type==='agentMessage'&&typeof item.text==='string')live.set(turn.turnId+'/'+item.id,item)
        if(item.type==='commandExecution'&&item.status==='inProgress'&&!turn.interruptedCommandExecutionItemIds?.includes(item.id)){
          tasks.set(item.id,{kind:'command',id:turn.turnId+'/'+item.id,name:String(item.command??'').slice(0,256),status:'inProgress'})
        }
        if(item.type==='collabAgentToolCall')for(const id of item.receiverThreadIds??[]){
          const state=item.agentsStates?.[id]
          tasks.set(id,{kind:'agent',id,name:String(state?.agentNickname??id).slice(0,128),status:typeof state?.status==='string'?state.status:'unknown'})
        }
      }
    }
    details.tasks=[...tasks.values()].slice(-64)
    const presentation={details,settings:turnSettings(conversation),model:conversation?.latestModel,effort:conversation?.latestReasoningEffort,used:info?.last?.totalTokens,spent:info?.total?.totalTokens,limit:info?.modelContextWindow}
    presentation.canRewind=conversation?.historyMode==='paginated'
    const replyRow=(turnId,item)=>({turnId,startedAtMs:item.startedAtMs,item:{
      type:item.type,id:item.id,text:item.text,phase:item.phase,delivery:item.delivery,questions:item.questions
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
        if(item?.type==='agentMessage'&&fresh?.text.length>item.text?.length&&fresh.text.startsWith(item.text)){
          data.push({...row,item:{...item,text:fresh.text}})
          continue
        }
        if(item?.type==='imageGeneration'){
          data.push({...row,item:{...item,result:null,originalDigest:await register(item.result)}})
        }else if(item?.type==='userMessage'){
          const content=[]
          for(const part of item.content){
            content.push(part.type==='image'?{type:'image',originalDigest:await register(part.url)}:part)
          }
          data.push({...row,item:{...item,content}})
        }else data.push(row)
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
      if(!params.cursor&&data.length){
        const turnId=data[0].turnId
        const turn=turns.find(t=>t.turnId===turnId)
        const items=turn?.items??[]
        const watch=bridge.watches?.get(params.threadId)
        const plan=watch?.plan?.turnId===turnId?watch.plan:items.findLast(i=>i.type==='todo-list')
        const error=watch?.error?.turnId===turnId?watch.error:items.at(-1)?.type==='error'?items.at(-1):null
        if(Array.isArray(plan?.plan)){
          const steps=plan.plan.slice(0,100).map(p=>({step:String(p.step??'').slice(0,1024),status:p.status}))
          data.unshift({turnId,item:{type:'orcaPlan',id:'orca-plan',plan:steps,explanation:plan.explanation?.slice(0,2048)}})
        }
        if(error?.message&&(!error.willRetry||turn?.status==='inProgress'||!turn)){
          data.unshift({turnId,item:{type:'orcaError',id:'orca-error',message:String(error.message).slice(0,1200),willRetry:error.willRetry===true}})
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
`
