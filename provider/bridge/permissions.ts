// Only the signed Desktop renderer resolves its project policy. No configuration or paths leave it.
export const desktopPermissions = String.raw`
  if(method==='permissionOptions'||method==='changePermission'){
    const {scope}=bridge
    const {threadId,cwd,parent,change,attach}=params
    const writing=method==='changePermission'
    const unavailable={status:'unavailable'},busy={status:'busy'},stale={status:'stale'}
    if(!desktop1218||!cwd||writing!==!!change||writing&&attach)return unavailable
    const rules=modules?.zi5V?.exports,modes=modules?.BDh2?.exports,visibility=modules?.UMmp?.exports
    const menu=modules?.kztp?.exports,profiles=modules?.V7cs?.exports
    const config=modules?.HnyO?.exports,resolve=modules?.bSBZ?.exports?.Y
    const windows=modules?.dcH5?.exports?.E,features=modules?.Fc5I?.exports?.B
    if(!rules||!modes||!visibility||!menu||!profiles||!config||!resolve||!features||!windows)return unavailable
    const owner=parent??threadId
    const matches=t=>t?.id===threadId&&t.cwd===cwd&&!t.parentThreadId&&!t.source?.subAgent&&
      !t.archived&&!t.ephemeral&&(t.attachedToThreadId??null)===(parent??null)&&(!parent||t.forkedFromId===parent)
    const visible=async()=>{
      const {data}=await client.sendRequest('thread/list',{currentAccountOnly:true,includedThreadIds:[owner],modelProviders:[],archived:false,limit:1})
      return data.length===1&&data[0].id===owner&&data[0].cwd===cwd&&!data[0].parentThreadId&&!data[0].source?.subAgent
    }
    const read=async()=>(await client.sendRequest('thread/read',{threadId,includeTurns:false})).thread
    let thread=await read()
    if(!matches(thread)||!await visible())return unavailable
    let chat=await client.getConversation(threadId)
    if(thread.status?.type==='notLoaded'||!chat?.latestThreadSettings){
      if(writing)return stale
      if(!['idle','notLoaded'].includes(thread.status?.type))return busy
      if(!attach)return {status:'ok',needsAttach:true}
      const attached=await client.resumeConversation({conversationId:threadId,model:null,reasoningEffort:null,
        workspaceRoots:[cwd],collaborationMode:chat?.latestCollaborationMode??null,intent:'view'})
      if(attached?.status!=='ready')return unavailable
      thread=await read()
      chat=await client.getConversation(threadId)
    }
    const valid=c=>c?.id===threadId&&c.cwd===cwd&&c.latestThreadSettings?.cwd===cwd&&
      !!c.latestThreadSettings.model&&c.latestThreadSettings.model===thread.model&&!c.deferredThreadSettings
    if(!matches(thread)||!valid(chat))return unavailable
    const current=chat.latestThreadSettings
    const [response,requirements]=await Promise.all([config.D(scope,queries,'local',cwd,false),config.G(scope,'local')])
    if(!response?.config||!requirements||!Object.hasOwn(requirements,'requirements'))return unavailable
    const policy=requirements.requirements
    if(policy?.allowLocal===false)return unavailable
    const resolved=resolve(response.config)
    const sandbox=scope.get(windows,'local')
    if(!sandbox||sandbox.isPending||sandbox.hasError||sandbox.isRequired!==false)return unavailable
    const raw=[]
    let cursor=null
    const seen=new Set()
    do{
      const page=await client.sendRequest('permissionProfile/list',{cursor,limit:100,cwd})
      if(!Array.isArray(page?.data))return unavailable
      raw.push(...page.data)
      cursor=page.nextCursor
      if(cursor&&(seen.has(cursor)||seen.size>=9))return unavailable
      seen.add(cursor)
    }while(cursor)
    if(!raw.length||raw.some(p=>typeof p?.id!=='string'||typeof p.allowed!=='boolean')||new Set(raw.map(p=>p.id)).size!==raw.length)return unavailable
    const listed=profiles.E(raw,policy,resolved.default_permissions)
    const allowed=new Set(listed.profiles.filter(p=>p.allowed===true).map(p=>p.id))
    const forced=rules.q1(policy,current.model)
    const showFull=visibility.c(scope.get(visibility.I))
    const projectless=chat.workspaceKind==='projectless'||thread.workspaceKind==='projectless'
    const basic=menu.T({requirements:policy,isProjectless:projectless})
    const catalog=modes.l({requirements:policy,resolvedConfig:resolved,isConfigDataPending:false,
      defaultWorkspaceWriteMode:basic,isGuardianApprovalEnabledByStatsig:scope.get(features)?.guardian_approval===true,
      isAutoReviewRequiredForSelectedModel:forced,showFullAccessInComposer:showFull})
    const available=visibility.o({availableAgentModes:catalog.availableAgentModes,showFullAccessInComposer:showFull})
    const choices=new Map()
    const roots=current.sandboxPolicy?.type==='workspaceWrite'?current.sandboxPolicy.writableRoots:[cwd]
    const named=id=>typeof id==='string'&&!id.startsWith(':')&&id.length>0&&id.length<=100&&
      id.trim()===id&&!/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(id)
    const option=(key,mode,profile)=>{
      if(!allowed.has(profile)||!available.includes(mode)||!rules.XP(mode,policy))return
      if(forced&&mode!=='guardian-approvals'||mode==='guardian-approvals'&&!catalog.isGuardianModeAvailable)return
      const p=rules.eg(mode,roots,resolved)
      const patch={approvalPolicy:p.approvalPolicy,approvalsReviewer:p.approvalsReviewer,...rules.oJ(p)}
      if(!patch.approvalPolicy||!patch.approvalsReviewer||patch.permissions!==profile||patch.sandboxPolicy)return
      choices.set(key,{mode,patch})
    }
    option('read-only','read-only',':read-only')
    if(menu.b(policy))option('workspace',basic,':workspace')
    option('review','guardian-approvals',':workspace')
    if(showFull&&catalog.canUnlock)option('full-access','full-access',':danger-full-access')
    if(!forced){
      if(catalog.canShowCustom&&catalog.availableAgentModes.includes('custom')){
        const p=rules.eg('custom',roots,resolved)
        const patch={approvalPolicy:p.approvalPolicy,approvalsReviewer:p.approvalsReviewer,...rules.oJ(p)}
        const kind=p.sandboxPolicy?.type
        const id=({readOnly:':read-only',workspaceWrite:':workspace',dangerFullAccess:':danger-full-access'})[kind]
        if(id&&allowed.has(id)&&(showFull||kind!=='dangerFullAccess')&&patch.approvalPolicy&&patch.approvalsReviewer&&
          (patch.permissions===id||!patch.permissions&&patch.sandboxPolicy?.type===kind))choices.set('custom',{mode:'custom',patch})
      }
      for(const id of allowed)if(named(id))choices.set('profile:'+id,{mode:'named',patch:{permissions:id}})
    }
    const identify=s=>{
      const id=s.activePermissionProfile?.id??s.permissions
      if(named(id))return 'profile:'+id
      const mode=rules.fD(s)
      if(mode==='granular'||mode==='auto')return 'workspace'
      if(mode==='guardian-approvals')return 'review'
      return ['read-only','full-access','custom'].includes(mode)?mode:null
    }
    const fields=s=>[s.model,s.activePermissionProfile?.id??s.permissions,s.sandboxPolicy,s.approvalPolicy,s.approvalsReviewer]
    const selected=identify(current)
    if(!selected||!current.sandboxPolicy||!current.approvalPolicy||!current.approvalsReviewer)return unavailable
    const runningTurn=async t=>{
      if(t.status?.type!=='active'||!Array.isArray(t.status.activeFlags)||t.status.activeFlags.length)return null
      const {data}=await client.sendRequest('thread/turns/list',{threadId,sortDirection:'desc',limit:1,itemsView:'summary'})
      const turn=data?.[0]
      if(turn?.status!=='inProgress'||typeof turn.id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(turn.id))return null
      if(turn.items?.some(item=>item.type==='contextCompaction'&&item.status!=='completed'))return null
      return turn.id
    }
    const turnId=await runningTurn(thread)
    const fingerprint=JSON.stringify([threadId,cwd,parent,turnId?['active',turnId]:['idle',thread.updatedAt],fields(current),[...choices],listed.defaultProfileId])
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fingerprint))
    const revision=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
    const inUse=(t,c)=>t.status?.type!==(turnId?'active':'idle')||!!t.status.activeFlags?.length||!!c.requests?.length||
      !!(turnId&&c.latestTurnId&&c.latestTurnId!==turnId)
    if(!writing)return {status:'ok',permission:{revision,current:selected,choices:[...choices.keys()],busy:inUse(thread,chat),active:!!turnId}}
    if(change.revision!==revision||change.confirmed!==true||!choices.has(change.value)||change.value===selected)return stale
    if(inUse(thread,chat))return busy
    const queue=await client.sendRequest('thread/queue/list',{threadId})
    if(!Array.isArray(queue?.data)||queue.data.length||queue.nextCursor)return busy
    if(!await visible())return unavailable
    const last=await read()
    const live=await client.getConversation(threadId)
    if(!matches(last)||!valid(live)||(!turnId&&last.updatedAt!==thread.updatedAt)||last.model!==thread.model||
      JSON.stringify(fields(live.latestThreadSettings))!==JSON.stringify(fields(current)))return stale
    if(inUse(last,live))return busy
    if(turnId&&await runningTurn(last)!==turnId)return stale
    const {mode,patch}=choices.get(change.value)
    try{
      if(mode==='named'){
        await client.updateThreadSettingsForNextTurn(threadId,patch,{ifModelEquals:live.latestModel,ifEffortEquals:live.latestReasoningEffort})
      }else{
        if(turnId)await client.updateThreadPermissions(threadId,patch,turnId)
        else await client.updateThreadPermissions(threadId,patch)
      }
      // The native setter can resolve before the thread settings event arrives. Only retry reads.
      for(const delay of [0,60,150,350,750]){
        if(delay)await new Promise(done=>setTimeout(done,delay))
        const after=await client.getConversation(threadId),next=after?.latestThreadSettings
        if(!valid(after))return {status:'unknown'}
        const profileId=next.activePermissionProfile?.id??next.permissions
        const same=patch.permissions?profileId===patch.permissions:JSON.stringify(next.sandboxPolicy)===JSON.stringify(patch.sandboxPolicy)
        if(!same||identify(next)!==change.value)continue
        const sameReviewer=next.approvalsReviewer===patch.approvalsReviewer||
          rules._K(next.approvalsReviewer)&&rules._K(patch.approvalsReviewer)
        if(mode!=='named'&&(!sameReviewer||JSON.stringify(next.approvalPolicy)!==JSON.stringify(patch.approvalPolicy)))continue
        if(matches(await read())&&await visible()){
          if(turnId&&patch.approvalsReviewer){
            const turn=Object.values(after.turnHistory?.entitiesByKey??{}).find(t=>t?.turnId===turnId)
            if(turn?.status==='inProgress'&&turn.appliedApprovalsReviewer===patch.approvalsReviewer)return {status:'ok',reviewerApplied:true}
          }
          return {status:'ok'}
        }
        break
      }
    }catch{}
    return {status:'unknown'}
  }
`;
