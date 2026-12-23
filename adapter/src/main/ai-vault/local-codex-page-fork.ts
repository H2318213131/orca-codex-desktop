// Let Desktop choose the side-chat lifetime, inherited context and model instructions.
export const desktopFork = `
  if(method==='fork'||method==='sideChat'){
    const {threadId,turnId,cwd,latest,projectless,newWorktree}=params
    const {scope,runtime}=bridge
    const unavailable={status:'unavailable'},unknown={status:'unknown'}
    const read=async id=>(await client.sendRequest('thread/read',{threadId:id,includeTurns:false})).thread
    let c=await client.getConversation(threadId)
    if(!c){
      const source=await read(threadId)
      if(source.cwd!==cwd||source.archived||source.status?.type!=='notLoaded')return unavailable
      const resume=await client.resumeConversation({conversationId:threadId,model:null,reasoningEffort:null,
        workspaceRoots:projectless?[]:[cwd],useAppServerPermissionDefault:runtime('OMIV')[names.permission](scope,'4226282475'),
        collaborationMode:null,showThreadGoalResumeConfirmation:false},{readResumeInputs:runtime('shRG')[names.inputs](scope,'local')})
      if(resume?.status!=='ready')return unavailable
      c=await client.getConversation(threadId)
    }
    if(c?.historyMode!=='paginated'||c.cwd!==cwd||c.sideConversation)return unavailable
    const common={scope,sourceConversationId:threadId,cwd,hostId:'local',collaborationMode:c.latestCollaborationMode??null}
    if(method==='sideChat'){
      const chunks=compactNames&&hasChunk(324810)?[992177,324810]:[compactNames?146124:117392]
      const open=(await desktopModule('AqOV',chunks))?.O
      if(typeof open!=='function')return unavailable
      const settings=runtime('OMIV'), data=runtime('Biv6')
      if(runtime('P7x7').C({hostId:'local',cwd})||scope.get(runtime('sS3i').F,threadId)||
        scope.get(data[names.archived],threadId)||scope.get(runtime('PCxL')[names.archiving],threadId)||
        scope.get(runtime('qixt')[names.mode])&&!scope.get(settings[names.flag],'2402779155'))return unavailable
      const parentNavigationPath=localThreadPath(threadId)
      if(!parentNavigationPath)return unavailable
      const instructionOverrides=runtime('zHSq').s(scope.get(settings[names.settings]),scope.get(data[names.model],threadId)??common.collaborationMode?.settings?.model??null)
      const result=await open({...common,threadSource:'user',parentNavigationPath,instructionOverrides})
      const child=result?.conversationId
      if(!child||child===threadId||result.hostId!=='local'||result.creation?.firstTurn?.status!=='not-requested')return unknown
      const side=await client.getConversation(child)
      if(!side?.sideConversation||side.cwd!==cwd||side.sideConversationParentNavigationPath!==parentNavigationPath||
        (side.attachedToThreadId??side.forkedFromId)!==threadId)return unknown
      return {status:'ok',threadId:child,persistent:result.persistent}
    }
    const fork=runtime('HScd')?.y
    if(typeof fork!=='function')return unavailable
    const turns=cursor=>client.sendRequest('thread/turns/list',{threadId,sortDirection:'desc',itemsView:'summary',limit:latest?1:50,cursor})
    let cursor,found=false
    for(let page=0;page<32;page++){
      const batch=await turns(cursor)
      found=latest?batch.data[0]?.id===turnId:batch.data.some(t=>t.id===turnId&&t.status==='completed'&&t.items?.some(item=>item.type==='agentMessage'))
      if(found||latest||!batch.nextCursor)break
      cursor=batch.nextCursor
    }
    if(!found)return {status:'stale'}
    if(newWorktree){
      if(projectless)return unavailable
      const start=runtime('o27H')?.[names.start],pending=runtime('ugET'),routes=runtime('V3rO')
      const blocked=runtime('YfKQ')?.[names.blocked],assignment=runtime('f3xH')?.k
      if(!start||!pending?.[names.pending]?.()||!pending[names.entries]||!blocked||blocked(scope,'local')||!assignment||!routes[names.serverId]||!routes[names.clientId])return unavailable
      const projectAssignment=assignment({type:'assignment',assignment:scope.get(runtime('ndjw')[names.assigned])?.[threadId],executionHostId:'local'})
      const {clientThreadId,pendingWorktreeId}=start({
        scope,hostId:'local',label:'Fork',sourceWorkspaceRoot:cwd,sourceWorkspaceRoots:scope.get(runtime('Biv6')[names.roots],threadId)??[cwd],
        startingState:{type:'working-tree'},localEnvironmentConfigPath:null,launchMode:'fork-conversation',
        projectAssignment,prompt:'Fork',startConversationParamsInput:null,sourceConversationId:threadId,
        sourceCollaborationMode:common.collaborationMode,targetTurnId:latest?null:turnId
      })
      if(!clientThreadId||!pendingWorktreeId)return unknown
      for(let i=0;i<120;i++){
        await new Promise(done=>setTimeout(done,500))
        const row=scope.get(pending[names.entries])?.find(r=>r.id===pendingWorktreeId)
        if(row?.phase==='failed')return unknown
        let child=row?.conversationStartResult?.conversationId??scope.get(routes[names.serverId],clientThreadId)
        if(!child&&i%4===3){
          const entries=await client.getForkTitleEntries()
          child=entries.find(r=>routes[names.clientId](scope,r.conversationId)===clientThreadId)?.conversationId
        }
        if(!child||child===threadId)continue
        const thread=await read(child).catch(()=>null)
        if(thread?.id===child&&thread.cwd&&thread.cwd!==cwd&&thread.forkedFromId===threadId)return {status:'ok',threadId:child}
      }
      return unknown
    }
    const result=await fork(scope,'local',{sourceConversationId:threadId,cwd,workspaceRoots:projectless?[]:[cwd],
      collaborationMode:common.collaborationMode,model:c.latestModel||undefined,reasoningEffort:c.latestReasoningEffort??null,
      ...(!latest?{lastTurnId:turnId}:{})})
    return {status:result?.conversationId&&result.synchronization?.status!=='failed'?'ok':'unknown',threadId:result?.conversationId}
  }
`
