// Desktop owns both the history replacement and the new turn. Never retry an uncertain edit.
export const desktopRewind = `
  if(method==='rewind'){
    const {threadId,turnId,itemId,latestTurnId,previous,text,cwd}=params
    let c=await client.getConversation(threadId)
    if(!await client.hasLocalHistorySubscription(threadId)){
      const resumed=await client.resumeConversation({conversationId:threadId,model:null,reasoningEffort:null,
        workspaceRoots:[cwd],collaborationMode:c?.latestCollaborationMode??null,intent:'view'})
      if(resumed?.status!=='ready')return {status:'unavailable'}
      c=await client.getConversation(threadId)
    }
    if(c?.historyMode!=='paginated'||!await client.hasLocalHistorySubscription(threadId))return {status:'unavailable'}
    const read=(cursor,limit)=>client.sendRequest('thread/turns/list',{threadId,cursor,limit,sortDirection:'desc',itemsView:'summary'})
    let cursor,found
    for(let i=0;i<32;i++){
      const {data,nextCursor}=await read(cursor,50)
      if(!i&&data[0]?.id!==latestTurnId)return {status:'stale'}
      if(data.some(t=>t.status==='inProgress'))return {status:'busy'}
      found=data.find(t=>t.id===turnId)
      if(found||!nextCursor)break
      cursor=nextCursor
    }
    const user=found?.items?.find(i=>i.type==='userMessage')
    const part=user?.content?.[0]
    if(user?.id!==itemId||user.content.length!==1||part?.type!=='text'||part.text!==previous||
      part.text_elements?.length||part.textElements?.length)return {status:'stale'}
    const entities=c.turnHistory?.entitiesByKey
    const turns=entities instanceof Map?[...entities.values()]:Object.values(entities??{})
    const target=turns.find(t=>t.turnId===turnId)
    if(!target||target.params?.input?.length!==1||target.params.input[0].text!==previous||
      target.params.attachments?.length||target.params.commentAttachments?.length)return {status:'unavailable'}
    const queue=await client.sendRequest('thread/queue/list',{threadId})
    if(queue.data.length||c.requests?.length||c.threadGoal?.status==='active')return {status:'busy'}
    const latest=(await read(undefined,1)).data[0]
    if(latest?.id!==latestTurnId||latest.status==='inProgress')return {status:'stale'}
    const requestId=crypto.randomUUID()
    const result=await client.editLastUserTurn(threadId,{turnId,allowEarlierMessages:true,
      clientUserMessageId:requestId,message:text,serviceTier:c.latestThreadSettings?.serviceTier})
    if(result==='superseded')return {status:'stale'}
    for(let i=0;i<10;i++){
      const fresh=(await read(undefined,1)).data[0]
      if(fresh?.id&&fresh.id!==latestTurnId&&fresh.id!==turnId&&fresh.items?.some(item=>
        item.type==='userMessage'&&item.clientId===requestId))return {status:'ok'}
      await new Promise(resolve=>setTimeout(resolve,200))
    }
    return {status:'unknown'}
  }
`
