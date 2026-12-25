// Keep the response inside Desktop. Only display names, tool counts and health leave it.
export const desktopMcpStatus = `
  if(method==='mcpStatus'){
    const {threadId}=params
    const servers=[]
    let cursor=null
    const seen=new Set()
    do{
      const page=await client.sendRequest('mcpServerStatus/list',{cursor,limit:100,detail:'toolsAndAuthOnly',threadId})
      if(!Array.isArray(page?.data))return {status:'unavailable'}
      for(const entry of page.data){
        const name=entry?.name
        if(typeof name!=='string'||!name.trim()||name.length>128||/[\\x00-\\x1f\\x7f]/.test(name))return {status:'unavailable'}
        const tools=entry.tools&&typeof entry.tools==='object'?Object.keys(entry.tools).length:null
        servers.push({name,tools,error:entry.toolsError!=null})
      }
      cursor=page.nextCursor
      if(servers.length>1000||cursor&&(seen.has(cursor)||seen.size>=9))return {status:'unavailable'}
      seen.add(cursor)
    }while(cursor)
    return {status:'ok',servers}
  }
`;
