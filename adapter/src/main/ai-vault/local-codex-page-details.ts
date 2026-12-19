import { desktopFork } from './local-codex-page-fork'
export const desktopDetails = `
  if(method==='findFiles'){
    const result=await client.sendRequest('fuzzyFileSearch',{roots:[params.root],query:params.query,cancellationToken:null})
    return {paths:result.files?.slice(0,200).map(f=>f.path)??[]}
  }
  if(method==='thread/loaded/list'){
    try {
      const {data,nextCursor}=await client.sendRequest(method,params)
      const sides=[]
      for(const id of data){
        const c=await Promise.resolve().then(()=>client.getConversation(id)).catch(()=>null)
        if(c?.sideConversation&&c.attachedToThreadId)sides.push({id,parent:c.attachedToThreadId})
      }
      return {data,nextCursor,sides}
    }catch{return {data:[]}}
  }
  ${desktopFork}
  if(method==='worker'){
    const {threadId,childId,cwd}=params
    const query={currentAccountOnly:true,parentThreadId:threadId,modelProviders:[],archived:false,limit:100,sourceKinds:['subAgentThreadSpawn'],...(childId?{includedThreadIds:[childId]}:{})}
    const children=async()=>{
      const {data}=await client.sendRequest('thread/list',query)
      return data.filter(child=>{
        const spawn=child.source?.subAgent?.thread_spawn
        return !child.archived&&child.cwd===cwd&&spawn?.parent_thread_id===threadId&&(!child.parentThreadId||child.parentThreadId===threadId)
      })
    }
    const rows=await children()
    if(!childId)return {status:'ok',tasks:rows.map(c=>({kind:'agent',id:c.id,name:c.source.subAgent.thread_spawn.agent_nickname||c.id,status:c.status?.type??'unknown'}))}
    const child=rows.find(t=>t.id===childId)
    if(!child)return {status:'unavailable'}
    const page=await client.sendRequest('thread/items/list',{threadId:childId,sortDirection:'desc',limit:24})
    if(!(await children()).some(t=>t.id===childId))return {status:'unavailable'}
    const lines=page.data.toReversed().flatMap(({item})=>item.type==='agentMessage'&&typeof item.text==='string'?[item.text.slice(0,4000)]:[])
    return {status:'ok',lines:[child.status?.type??'',...lines],more:!!page.nextCursor}
  }
`
