// Desktop stores a pinned /btw as a content tab on its owner, not as a pinned thread.
export const desktopPins = `
  const pinModule=id=>bridge.runtime?.c?.[id]?.exports
  const localPins=data=>data?.threadIdsByHostId==null?data?.threadIds:data.threadIdsByHostId.local??[]
  const pinnedTabs=()=>{
    const tabs=pinModule('TjTj')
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
      const tabs=pinModule('TjTj'),routes=pinModule('V3rO')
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
    const toggle=pinModule('sq4L')?.L
    const service=pinModule('GaA7')?.appServices?.pinnedThreads
    const resolve=pinModule('q77y')?.P
    if(!toggle||!service?.list||!resolve)return unavailable
    const read=async()=>localPins(await resolve(service.list({hostId:'local',useAppServerPins:true})))
    const ids=await read()
    if(!Array.isArray(ids))return unavailable
    if(ids.includes(threadId)!==pinned){
      const changed=await toggle(scope,threadId,pinned,undefined,{hostId:'local'})
      if(changed===false)return unavailable
      if((await read())?.includes(threadId)!==pinned)return unknown
    }
    if(readPins().pinnedThreadIds?.includes(threadId)!==pinned){
      await queries?.invalidateQueries?.({queryKey:['vscode','list-pinned-threads'],refetchType:'all'})
    }
    return readPins().pinnedThreadIds?.includes(threadId)===pinned?ok:unknown
  }
`
