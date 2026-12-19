// The native client owns the stream. Each watcher gets an independent cursor and a bounded tail.
export const desktopWatch = `
  if(method==='activeCommand'){
    const {threadId,turnId,commandId}=params
    const conversation=await client.getConversation(threadId)
    const entities=conversation?.turnHistory?.entitiesByKey
    const turns=entities instanceof Map?[...entities.values()]:Object.values(entities??{})
    const turn=turns.find(t=>t.turnId===turnId)
    return {active:turn?.status==='inProgress'&&!turn.interruptedCommandExecutionItemIds?.includes(commandId)&&
      turn.items?.some(item=>item.type==='commandExecution'&&item.status==='inProgress'&&item.id===commandId)===true}
  }
  if(method==='watch'){
    const id=params.threadId
    const watches=bridge.watches??=new Map()
    let state=watches.get(id)
    if(!state){
      if(watches.size>=32)return {status:'unavailable'}
      const wake=new Set(), streams=new Map()
      state={epoch:crypto.randomUUID(),sequence:0,wake,streams}
      watches.set(id,state)
      const methods=[
        'turn/started','turn/completed','item/started','item/completed','item/agentMessage/delta',
        'item/commandExecution/outputDelta','item/fileChange/patchUpdated','thread/tokenUsage/updated',
        'thread/status/changed','error','turn/plan/updated','thread/goal/updated','thread/goal/cleared',
        'thread/reverted'
      ]
      const listener=event=>{
        const p=event?.params
        if(p?.threadId!==id)return
        const method=event.method
        if(method==='turn/started'||method==='thread/reverted'){
          state.plan=undefined
          state.error=undefined
        }
        if(method==='turn/plan/updated'&&p.turnId&&Array.isArray(p.plan)){
          state.plan={turnId:p.turnId,plan:p.plan.slice(0,100),explanation:p.explanation}
        }
        if(method==='error'&&p.turnId)state.error={turnId:p.turnId,message:p.error?.message,willRetry:p.willRetry}
        if(state.error?.willRetry&&['item/agentMessage/delta','item/commandExecution/outputDelta','item/started','turn/completed'].includes(method)){
          state.error=undefined
          state.epoch=crypto.randomUUID()
        }
        const delta=method==='item/agentMessage/delta'||method==='item/commandExecution/outputDelta'
        const key=p.itemId??p.item?.id
        if(method==='turn/started'||method==='turn/completed'||method==='thread/reverted')streams.clear()
        if(method==='item/completed')streams.delete(key)
        if(method==='item/started'&&key&&p.turnId){
          const item=p.item
          const command=item.type==='commandExecution'
          if(command||item.type==='agentMessage'){
            if(streams.size>=8)streams.delete(streams.keys().next().value)
            const text=(command?item.aggregatedOutput:item.text)??''
            if(typeof text==='string'&&text.length<=32768)streams.set(key,{
              turnId:p.turnId,itemId:key,text,at:Date.now(),
              ...(command?{command:String(item.command??'').slice(0,2048)}:{})
            })
          }
        }
        const stream=streams.get(key)
        if(delta&&stream&&stream.turnId===p.turnId&&typeof p.delta==='string'&&stream.text.length+p.delta.length<=32768){
          stream.text+=p.delta
          state.sequence++
        }else{
          if(delta)streams.delete(key)
          state.epoch=crypto.randomUUID()
          state.sequence=0
        }
        for(const done of wake)done()
      }
      try{
        state.ready=Promise.resolve(client.subscribe({type:'notification',key:{hostId:'local'},methods,listener}))
      }catch(error){watches.delete(id);throw error}
    }
    let sub
    try{sub=await state.ready}catch(error){watches.delete(id);throw error}
    clearTimeout(state.timer)
    state.timer=setTimeout(()=>{
      if(watches.get(id)===state)watches.delete(id)
      sub?.[Symbol.dispose]?.()
    },13000)
    const version=()=>state.epoch+':'+state.sequence
    if(params.version===version())await new Promise(resolve=>{
      const done=()=>{clearTimeout(timer);state.wake.delete(done);resolve()}
      const timer=setTimeout(done,4500)
      state.wake.add(done)
    })
    if(params.version===version())return {status:'ok',version:version()}
    const streams=[]
    let remaining=48000
    for(const row of [...state.streams.values()].reverse()){
      if(row.text.length>remaining)continue
      remaining-=row.text.length
      streams.unshift({...row})
    }
    return {status:'ok',version:version(),streams,incremental:!!params.version?.startsWith(state.epoch+':')&&streams.length>0}
  }
`
