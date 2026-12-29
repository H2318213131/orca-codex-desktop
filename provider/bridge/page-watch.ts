// Orca's native notification cursor, narrowed to this panel's assistant messages.
// Each reader owns its version. There is only one Desktop subscription per selected thread.
export const desktopWatch = `
  if(method==='watch'){
    const {threadId:id,owner}=params
    const unavailable={status:'unavailable'}
    if(!owner||!id)return unavailable
    const watches=bridge.watches??=new Map()
    let state=watches.get(id)
    if(params.stop){
      state?.release(owner)
      return {status:'ok'}
    }
    if(params.version&&!state?.owners.has(owner))return unavailable
    if(!state){
      if(watches.size>=32||typeof client.subscribe!=='function')return unavailable
      const streams=new Map(), owners=new Map(), probes=new Map()
      const forget=key=>{
        clearTimeout(probes.get(key)?.timer)
        probes.delete(key)
      }
      const notify=(delay,queueOnly=false)=>{
        for(const cursor of owners.values())cursor.queueOnly=queueOnly&&cursor.queueOnly!==false
        if(owners.size&&!state.flush){
          state.flush=setTimeout(()=>{
            state.flush=undefined
            for(const cursor of owners.values())cursor.done?.()
          },delay)
        }
      }
      state={epoch:crypto.randomUUID(),sequence:0,streams,owners,
        release(key){
          const cursor=owners.get(key)
          if(cursor){
            clearTimeout(cursor.timer)
            owners.delete(key)
            cursor.done?.()
          }
          if(owners.size||watches.get(id)!==state)return
          for(const key of probes.keys())forget(key)
          watches.delete(id)
          clearTimeout(state.flush)
          state.sub?.[Symbol.dispose]?.()
        }
      }
      watches.set(id,state)
      const methods=[
        'turn/started','turn/completed','item/started','item/completed','item/agentMessage/delta',
        'thread/tokenUsage/updated','thread/status/changed','error','thread/reverted','thread/queue/changed',
        'thread/settings/updated','thread/name/updated','thread/archived','thread/deleted','account/updated'
      ]
      // A late baseline must include every delta observed since joining this item, exactly once.
      const maxAttempts=4
      const resume=async probe=>{
        const {key,turnId,tail}=probe
        const current=()=>owners.size&&watches.get(id)===state&&probes.get(key)===probe
        if(!current()||!tail||probe.reading||probe.attempts>=maxAttempts)return
        probe.reading=true
        probe.attempts++
        try{
          const conversation=await client.getConversation(id)
          if(!current()||probe.tail!==tail||
            conversation?.threadId&&conversation.threadId!==id||conversation?.hostId&&conversation.hostId!=='local')return
          const entities=conversation?.turnHistory?.entitiesByKey
          const turns=entities instanceof Map?[...entities.values()]:Object.values(entities??{})
          const turn=turns.find(t=>t.turnId===turnId&&t.status==='inProgress')
          const item=turn?.items?.find(i=>i.id===key)
          if(item?.type!=='agentMessage')return
          const text=item.text
          if(typeof text!=='string'||text.length>32768||!text.endsWith(tail)||streams.size>=8)return
          streams.set(key,{turnId,itemId:key,text})
          forget(key)
          state.epoch=crypto.randomUUID()
          state.sequence=0
          notify(30)
        }catch{}finally{
          probe.reading=false
          if(current()&&probe.tail&&probe.attempts<maxAttempts&&(probe.attempts<=2||probe.tail!==tail)){
            probe.timer=setTimeout(()=>{
              probe.timer=undefined
              void resume(probe)
            },probe.attempts===1?100:350)
          }
        }
      }
      const listener=event=>{
        const p=event?.params??{},method=event?.method
        if(watches.get(id)!==state||state.invalid||!methods.includes(method)||
          p.hostId&&p.hostId!=='local'||p.threadId!==id&&method!=='account/updated')return
        if(method==='account/updated'||method==='thread/deleted'||method==='thread/archived'){
          state.invalid=true
          streams.clear()
          for(const key of probes.keys())forget(key)
          for(const cursor of owners.values())cursor.done?.()
          return
        }
        const delta=method==='item/agentMessage/delta'
        const key=p.itemId??p.item?.id
        if(method==='turn/started'||method==='turn/completed'||method==='thread/reverted'){
          streams.clear()
          for(const key of probes.keys())forget(key)
        }
        if(method==='item/started'||method==='item/completed'){
          forget(key)
          streams.delete(key)
        }
        if(method==='item/started'&&key&&p.turnId&&p.item?.type==='agentMessage'){
          if(streams.size>=8)streams.delete(streams.keys().next().value)
          const text=p.item.text??''
          if(typeof text==='string'&&text.length<=32768)streams.set(key,{turnId:p.turnId,itemId:key,text})
        }
        const stream=streams.get(key)
        if(delta&&stream&&stream.turnId===p.turnId&&typeof p.delta==='string'&&stream.text.length+p.delta.length<=32768){
          stream.text+=p.delta
          state.sequence++
        }else{
          if(delta)streams.delete(key)
          state.epoch=crypto.randomUUID()
          state.sequence=0
          if(delta&&!stream&&owners.size&&key&&p.turnId&&typeof p.delta==='string'&&p.delta&&
            typeof client.getConversation==='function'){
            if(!probes.has(key)&&probes.size<8)probes.set(key,{key,turnId:p.turnId,tail:'',attempts:0})
            const probe=probes.get(key)
            if(probe&&probe.tail!==null&&(probe.attempts<maxAttempts||probe.reading)){
              if(probe.turnId!==p.turnId||probe.tail.length+p.delta.length>32768){
                probe.tail=null
              }else{
                probe.tail+=p.delta
                if(!probe.timer&&!probe.reading)void resume(probe)
              }
            }
          }
        }
        notify(delta?(streams.has(key)?100:350):30,method==='thread/queue/changed')
      }
      try{
        state.ready=Promise.resolve(client.subscribe({type:'notification',key:{hostId:'local'},methods,listener})).then(sub=>{
          if(typeof sub?.[Symbol.dispose]!=='function')throw Error('Subscription unavailable')
          if(watches.get(id)!==state)sub[Symbol.dispose]()
          else state.sub=sub
        })
      }catch{watches.delete(id);return unavailable}
    }
    let cursor=state.owners.get(owner)
    if(!cursor){
      if(state.owners.size>=32)return unavailable
      cursor={}
      state.owners.set(owner,cursor)
      cursor.timer=setTimeout(()=>state.release(owner),60000)
    }
    try{await state.ready}catch{state.release(owner);return unavailable}
    if(watches.get(id)!==state||state.owners.get(owner)!==cursor)return unavailable
    clearTimeout(cursor.timer)
    const version=()=>state.epoch+':'+state.sequence
    // An idle acknowledgement sends only the version. It never causes a conversation read.
    if(!state.invalid&&params.version&&(params.version===version()||state.flush))await new Promise(resolve=>{
      const done=()=>{clearTimeout(timer);cursor.done=undefined;resolve()}
      const timer=setTimeout(done,60000)
      cursor.done=()=>{
        if(state.invalid||params.version!==version()||state.owners.get(owner)!==cursor)done()
      }
    })
    if(state.owners.get(owner)!==cursor)return unavailable
    // Also reclaim a reader that disconnected before acknowledging the previous delivery.
    cursor.timer=setTimeout(()=>state.release(owner),60000)
    if(state.invalid)return {status:'identity'}
    if(params.version===version())return {status:'ok',version:version()}
    const streams=[]
    let remaining=48000
    for(const row of [...state.streams.values()].reverse()){
      if(row.text.length>remaining)continue
      remaining-=row.text.length
      streams.unshift({...row})
    }
    const incremental=!!params.version?.startsWith(state.epoch+':')&&streams.length>0&&streams.length===state.streams.size
    const result={status:'ok',version:version(),streams,incremental}
    if(cursor.queueOnly&&params.version&&cursor.version===params.version)result.queueBase=params.version
    cursor.queueOnly=undefined
    cursor.version=result.version
    return result
  }
`;
