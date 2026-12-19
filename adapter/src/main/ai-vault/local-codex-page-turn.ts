export const desktopTurn = `
  const canContinue=typeof client.startEmptyTurn==='function'
  if(method==='continueInterrupted'){
    const {threadId,turnId}=params
    const unavailable={status:'unavailable'}
    const latest=async()=> (await client.sendRequest('thread/turns/list',{
      threadId,sortDirection:'desc',itemsView:'summary',limit:1
    })).data[0]
    const gate=bridge.runtime?.c?.tTIR?.exports
    if(!canContinue||gate&&!gate.g(threadId))return unavailable
    try{
      const c=await client.getConversation(threadId)
      const {thread}=await client.sendRequest('thread/read',{threadId,includeTurns:false})
      if(thread?.id!==threadId||!['idle','notLoaded'].includes(thread.status?.type)||c?.requests?.length)return unavailable
      const turn=await latest()
      if(turn?.id!==turnId||turn.status!=='interrupted')return unavailable
      const options={turnTrigger:'resume_interrupted_task',collaborationMode:c?.latestCollaborationMode??null}
      const resume=bridge.runtime?.c?.VvpR?.exports?.[names.resume]
      if(typeof resume==='function')await resume(bridge.scope,'local',threadId,options)
      else await client.startEmptyTurn(threadId,options)
      for(let n=0;n<8;n++){
        const next=await latest()
        if(next?.id&&next.id!==turnId)return {status:'started'}
        await new Promise(resolve=>setTimeout(resolve,150))
      }
      return {status:'unknown'}
    }finally{gate?.w(threadId)}
  }
  if(method==='thread/turns/list'){
    const {observe,...args}=params
    const {data}=await client.sendRequest(method,args)
    const t=data[0]
    if(!t)return {data:[]}
    const summary=t.items??[]
    const isQuestion=item=>item.type==='agentMessage'&&item.delivery==='async'&&item.questions?.length&&item.id
    let live
    if(t.status==='inProgress'||summary.some(isQuestion)){
      const conversation=await Promise.resolve().then(()=>client.getConversation(args.threadId)).catch(()=>null)
      const entities=conversation?.turnHistory?.entitiesByKey
      const turns=entities instanceof Map?[...entities.values()]:Object.values(entities??{})
      live=turns.find(turn=>turn?.turnId===t.id)
      if(!live)live=await Promise.resolve().then(()=>client.getTurn(args.threadId,t.id)).catch(()=>null)
    }
    // A summary can stop at the first question even after the same turn has resumed.
    const items=live?.items??[]
    let question
    for(const item of items){
      if(item.type==='userMessage')question=undefined
      else if(isQuestion(item)){
        const original=summary.find(s=>s.id===item.id)
        question={id:item.id,at:original?.completedAtMs??original?.startedAtMs??item.completedAtMs??item.startedAtMs}
      }else if(question&&['commandExecution','fileChange','agentMessage','webSearch','collabAgentToolCall','imageGeneration'].includes(item.type)){
        question.continued=true
      }
    }
    if(!items.length){
      const last=summary.at(-1)
      if(last&&isQuestion(last))question={id:last.id,at:last.completedAtMs??last.startedAtMs,continued:true}
    }
    const compacting=!!observe&&items.some(item=>item.type==='contextCompaction'&&item.completed===false)
    const compacted=t.status==='completed'&&summary.some(i=>i.type==='contextCompaction'&&i.completed!==false)
    if(t.status==='failed')question=undefined
    return {data:[{id:t.id,status:t.status,canContinue,error:t.status==='failed'?t.error?.message?.slice(0,1200):undefined,startedAt:t.startedAt,completedAt:t.completedAt,model:t.model,effort:t.effort,question,compacting,compacted,...(args.limit===2?{hasUserPrompt:summary.some(item=>item.type==='userMessage')||items.some(item=>item.type==='userMessage')}: {})},...(args.limit===2&&typeof data[1]?.id==='string'?[{id:data[1].id}]:[])]}
  }
`
