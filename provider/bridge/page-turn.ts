// The current turn's question identities are independent of the visible transcript window.
const desktopQuestions = String.raw`
    const acceptedReplies=item=>{
      const parts=item.type==='userMessage'?item.content:
        item.type==='steeringUserMessage'&&(item.status==='accepted'||item.steerAcknowledged===true)?item.input:null
      if(!Array.isArray(parts))return []
      const text=parts.filter(p=>p.type==='text').map(p=>p.text).join('\n')
      if(!text.includes('<send_user_message_question_reply>'))return []
      const parse=modules?.Grdb?.exports?.I
      const body=text.trim()
      let replies
      try{
        replies=parse?parse(body):body.startsWith('<send_user_message_question_reply>')&&body.endsWith('</send_user_message_question_reply>')?
          JSON.parse(body.slice('<send_user_message_question_reply>'.length,-'</send_user_message_question_reply>'.length)):null
      }catch{return []}
      return [replies].flat().filter(r=>typeof r?.questionItemId==='string'&&typeof r.question==='string'&&typeof r.answer==='string')
    }
    const readQuestionState=()=>{
      const scope=bridge.scope,list=modules?.qFGj?.exports?.hO
      const key={hostId:'local',threadId:args.threadId}
      return {scope,list,key,state:scope&&list?scope.get(list,key):null}
    }
    const hasIndexedQuestions=()=>{
      try{
        const {state}=readQuestionState()
        const index=state?.unansweredAsyncQuestions
        return state?.latestTurnId===t.id&&state.latestTurnStatus===t.status&&
          index?.turnId===t.id&&index.status===t.status&&!!index.questionIds?.length
      }catch{return false}
    }
    const questionIndex=(catalog=false)=>{
      const threadId=args.threadId,turnId=t.id
      const {scope,list,key,state}=readQuestionState()
      const forms=modules?.P2sh?.exports?.T
      const index=state?.unansweredAsyncQuestions
      if(state?.latestTurnId&&state.latestTurnId!==turnId||state?.latestTurnStatus&&state.latestTurnStatus!==t.status)return
      if(index&&(index.turnId!==turnId||index.status!==t.status||!Array.isArray(index.questionIds)))return
      if(live?.turnId&&live.turnId!==turnId||live?.status&&live.status!==t.status)return
      const indexed=state?.latestTurnId===turnId&&state.latestTurnStatus===t.status&&'unansweredAsyncQuestions' in state
      if(index&&(index.threadId&&index.threadId!==threadId||index.hostId&&index.hostId!=='local'||catalog&&!indexed))return
      const ids=new Set(),wanted=new Set()
      if(index){
        if(index.questionIds.length>4096)return
        for(const id of index.questionIds){
          if(typeof id!=='string'||id.length>1024)return
          const k=JSON.parse(id)
          if(!Array.isArray(k)||k.length!==3||k[0]!=='request_user_input_async'||typeof k[1]!=='string'||!k[1]||!Number.isInteger(k[2])||k[2]<0||k[2]>=64)return
          const form=forms&&index.entityKey?scope.get(forms,{...key,entityKey:index.entityKey,itemId:id}):null
          if(form?.turnId&&form.turnId!==turnId)return
          if(form?.isSkipped||form?.submission?.answer!=null)continue
          if(['sending','displayed','awaiting-history'].includes(form?.submission?.phase)){
            if(catalog)continue
            return
          }
          ids.add(id)
          wanted.add(k[1])
        }
      }
      return {index,scope,list,key,ids,wanted,empty:indexed&&index===null||index&&!ids.size}
    }
    const canceled=item=>['cancelled','canceled','failed','interrupted'].includes(item.status)
    const validQuestions=questions=>Array.isArray(questions)&&questions.length>0&&questions.length<=64&&
      !questions.some(q=>q?.isSecret||typeof q?.title!=='string'||
        q.options!=null&&(!Array.isArray(q.options)||q.options.some(label=>typeof label!=='string')))
    // A directory poll can see an indexed item outside the loaded window. Never fetch its body.
    const catalogQuestion=()=>{
      const snapshot=questionIndex(true)
      // Null keeps a previously verified turn eligible for recheck without advertising a stale prompt.
      if(!snapshot)return null
      if(snapshot.empty)return
      const {index,ids,wanted}=snapshot
      if(!index&&(live?.turnId!==t.id||!items.length))return null
      const visible=new Map(),cancelled=new Set(),answered=new Map()
      const accepted=item=>item.type==='userMessage'||item.type==='steeringUserMessage'&&
        (item.status==='accepted'||item.steerAcknowledged===true)
      const progressed=item=>accepted(item)||['commandExecution','fileChange','agentMessage','webSearch',
        'collabAgentToolCall','imageGeneration'].includes(item.type)
      for(const item of items){
        if(!item)continue
        if(accepted(item)&&ids.size){
          for(const {questionItemId:id,question} of acceptedReplies(item))if(ids.has(id))answered.set(id,question)
        }
        if(item.type!=='agentMessage'||typeof item.id!=='string'||!item.id||
          !(index?wanted.has(item.id):isQuestion(item)))continue
        const questions=item.questions
        if(canceled(item)||(!index||questions!=null)&&!validQuestions(questions)){
          cancelled.add(item.id)
          continue
        }
        for(let i=0;i<(questions?.length??0);i++){
          const id=JSON.stringify(['request_user_input_async',item.id,i])
          answered.delete(id)
          if(!index)ids.add(id)
        }
        visible.set(item.id,item)
      }
      if(!index&&!visible.size&&!cancelled.size&&live.itemsPagination?.hasLoadedOldest===false)return null
      const pending=new Set()
      for(const key of ids){
        const [,id,i]=JSON.parse(key),questions=visible.get(id)?.questions
        if(answered.has(key)){
          const prompt=questions?.[i]??summary.find(s=>s.id===id)?.questions?.[i]
          if(!prompt||prompt.title===answered.get(key))continue
        }
        if(!questions||i<questions.length)pending.add(id)
      }
      const id=[...visible.keys(),...wanted].find(id=>pending.has(id)&&!cancelled.has(id))
      if(!id)return
      const item=visible.get(id)
      const later=rows=>{
        const at=rows.findIndex(s=>s?.id===id)
        return at>=0&&rows.slice(at+1).some(progressed)
      }
      const continued=later(items)||later(summary)||
        !item&&live?.itemsPagination?.hasLoadedOldest===false&&items.some(progressed)
      return {id,...(continued?{continued:true}:{})}
    }
`;

// Project only the latest turn and its pending state, never the underlying forms or responses.
export const desktopTurn = `
  if(method==='thread/turns/list'){
    const args={threadId:params.threadId,sortDirection:'desc',limit:1,itemsView:'summary'}
    const {data}=await client.sendRequest(method,args)
    const t=data[0]
    if(!t)return {data:[]}
    const summary=t.items??[]
    const isQuestion=item=>item.type==='agentMessage'&&item.delivery==='async'&&item.questions?.length&&item.id
    let live,conversation
    ${desktopQuestions}
    if(t.status==='inProgress'||summary.some(isQuestion)||t.status==='completed'&&hasIndexedQuestions()){
      conversation=await Promise.resolve().then(()=>client.getConversation(args.threadId)).catch(()=>null)
      if(conversation?.threadId&&conversation.threadId!==args.threadId||conversation?.hostId&&conversation.hostId!=='local')conversation=null
      const entities=conversation?.turnHistory?.entitiesByKey
      const turns=entities instanceof Map?[...entities.values()]:Object.values(entities??{})
      live=turns.find(turn=>turn?.turnId===t.id)
      if(!live)live=await Promise.resolve().then(()=>client.getTurn(args.threadId,t.id)).catch(()=>null)
      if(live?.threadId&&live.threadId!==args.threadId||live?.hostId&&live.hostId!=='local')live=null
    }
    const items=Array.isArray(live?.items)?live.items:[]
    const requests=t.status==='inProgress'&&Array.isArray(conversation?.requests)?conversation.requests.filter(r=>
      r.params?.threadId===args.threadId&&r.params.turnId===t.id&&
      ['item/tool/requestUserInput','item/tool/requestOptionPicker','item/commandExecution/requestApproval',
        'item/fileChange/requestApproval','mcpServer/elicitation/request'].includes(r.method)):[]
    let question
    if(!requests.length&&t.id&&['completed','inProgress'].includes(t.status)){
      try{question=catalogQuestion()}catch{question=null}
    }
    return {data:[{id:t.id,status:t.status,startedAt:t.startedAt,completedAt:t.completedAt,question}]}
  }
`;
