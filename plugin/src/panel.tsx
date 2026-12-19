import {atom,read,set,plugin,Stack,Row,Heading,Text,Badge,Button,Input,Select,Textarea,List,ListItem,Card,Separator,RelativeTime,Spinner,EmptyState} from 'orca'
import type {Action,Catalog,Chat,Page} from './protocol'

const catalog=atom<Catalog|null>(null)
const selection=atom<Chat|null>(null)
const draftProject=atom<string|null>(null)
const transcript=atom<Page|null>(null)
const pending=atom(false)
const notice=atom('')
const search=atom('')
const filter=atom('')
const offset=atom(0)
const drafts=atom<Record<string,string>>({})
const uncertain=atom(false)
const labels:Record<string,string>={
  offline:'连接未就绪。请确认已用随附的启动器打开本机 Codex Desktop，并检查版本与当前账号。',
  invalid:'请输入普通文本。独立面板不执行斜杠命令。',
  stale:'目录有变化，请刷新后再选择会话。',
  readOnly:'在 Orca 插件设置里开启「允许在独立面板发送消息」后再刷新。',
  busy:'会话或连接正忙，请刷新查看状态。',
  unconfirmed:'无法确认是否已发送。请先在官方 Desktop 核实，避免重复提交。'
}
function key(){ return read(selection)?.id ?? 'new:'+read(draftProject) }
function edit(text:string){set(drafts,{...read(drafts),[key()]:text})}
function back(){
  set(transcript,null);set(selection,null);set(draftProject,null);set(notice,'');set(uncertain,false)
}
async function run(action:Action, next?:Chat){
  if(read(pending))return
  set(pending,true);set(notice,'')
  const writing=action.kind==='create'||action.kind==='send'
  try{
    const answer=await plugin.request('desktop',action,{timeoutMs:writing?120000:60000})
    if('error' in answer){
      if(answer.error==='unconfirmed')set(uncertain,true)
      set(notice,labels[answer.error]??'操作未完成，请刷新重试。')
    }else if('threads' in answer){
      set(catalog,answer);set(offset,0)
    }else if('messages' in answer){
      if(next)set(selection,next)
      set(transcript,answer);set(uncertain,false)
    }else if('id' in answer){
      edit('')
      if(action.kind==='create'){
        const item={id:answer.id,title:'新聊天',group:action.project??'chats',active:true}
        set(selection,item);set(draftProject,null)
      }
      set(transcript,null);set(notice,'已送达。点击刷新查看最新回复。')
    }
  }catch{
    set(uncertain,writing)
    set(notice,writing?labels.unconfirmed!:'无法连接插件进程，请检查插件授权后重试。')
  }finally{set(pending,false)}
}
function open(chat:Chat){return run({kind:'read',id:chat.id},chat)}

export default function Panel(){
  const data=read(catalog),chat=read(selection),draft=read(draftProject)
  const page=read(transcript),busy=read(pending),info=read(notice)
  const query=read(search).trim().toLowerCase(),group=read(filter),start=read(offset)
  const all=(data?.threads??[]).filter(t=>(!group||t.group===group)&&
    [t.project,t.title].join(' ').toLowerCase().includes(query))
  const value=read(drafts)[key()]??''
  const writingAllowed=page?.enabled??data?.enabled??false
  const project=data?.projects.find(p=>p.id===(draft??group))
  const refresh=()=>chat?open(chat):run({kind:'list'})
  return <Stack gap="md">
    <Row justify="between" wrap>
      <Heading>Codex Desktop</Heading>
      {data?<Badge tone={writingAllowed?'success':'neutral'}>{writingAllowed?'可发送':'只读'}</Badge>:null}
    </Row>
    {busy?<Spinner label="正在连接本机…"/>:null}
    {info?<Text tone={info.startsWith('已送达')?'success':'warning'}>{info}</Text>:null}
    {!data?<EmptyState title="连接你的桌面会话" description="仅连接本机已打开的官方 Codex。选中会话后才读取消息。">
      <Button disabled={busy} onPress={()=>void refresh()}>读取会话目录</Button>
    </EmptyState>:chat||draft!==null?<Stack gap="md">
      <Row justify="between">
        <Button variant="ghost" disabled={busy} onPress={()=>{back();void run({kind:'list'})}}>返回列表</Button>
        {chat?<Button variant="outline" disabled={busy} onPress={()=>void refresh()}>刷新</Button>:null}
      </Row>
      <Heading level={2}>{chat?.title??(project?'新会话 · '+project.name:'新聊天')}</Heading>
      {page?<Stack gap="sm">
        <Text muted size="sm">{page.active?'运行中 · 刷新查看进度':'最近的对话'}</Text>
        {page.partial?<Text muted size="xs">节选最近消息，完整记录请在官方 Desktop 中查看。</Text>:null}
        {page.messages.map((m,i)=><Card key={String(i)} title={m.user?'你':'Codex'}><Text>{m.text}</Text></Card>)}
        {page.sides.length?<List label="侧聊">{page.sides.map(s=><ListItem key={s.id} title={'/btw · '+s.title} disabled={busy} onPress={()=>void open(s)}/>)}</List>:null}
      </Stack>:null}
      {writingAllowed?<Stack gap="sm">
        <Textarea label="消息" rows={4} maxLength={8000} value={value} disabled={busy} onChange={edit} placeholder="输入消息"/>
        <Button disabled={busy||!value.trim()||!!page?.active||read(uncertain)||!!(chat&&!page)}
          onPress={()=>void run(chat?{kind:'send',id:chat.id,text:value}:{kind:'create',project:draft||null,text:value})}>
          {page?.active?'等待当前回合结束':'发送'}
        </Button>
      </Stack>:<Text muted>可在插件设置中允许手动发送。</Text>}
    </Stack>:<Stack gap="sm">
      <Input label="搜索" type="search" labelHidden placeholder="搜索项目或会话" value={read(search)} onChange={s=>{set(search,s);set(offset,0)}}/>
      <Select label="项目" value={group||'*'} options={[{value:'*',label:'全部会话'},{value:'chats',label:'无项目聊天'},...data.projects.slice(0,498).map(p=>({value:p.id,label:p.name}))]} onChange={s=>{set(filter,s==='*'?'':s);set(offset,0)}}/>
      <Row justify="between">
        <Button variant="outline" disabled={busy} onPress={()=>void refresh()}>刷新目录</Button>
        {data.enabled?<Button disabled={busy} onPress={()=>{set(notice,'');set(draftProject,project?.id??'')}}>{project?'项目内新建':'新聊天'}</Button>:null}
      </Row>
      {!data.enabled?<Text muted size="xs">要发消息，可在插件设置中允许手动发送，然后刷新目录。</Text>:null}
      <Separator/>
      <Text muted size="sm">{all.length+' 条会话'}</Text>
      <List label="会话">{all.slice(start,start+24).map(t=>
        <ListItem key={t.id} title={(t.pinned?'置顶 · ':'')+t.title} description={t.project||'Codex'} disabled={busy} onPress={()=>void open(t)}>
          <Row gap="xs">{t.active?<Badge tone="warning">进行中</Badge>:null}{t.updated?<RelativeTime at={t.updated}/>:null}</Row>
        </ListItem>)}</List>
      {all.length>24?<Row justify="between"><Button variant="ghost" disabled={busy||start===0} onPress={()=>set(offset,start-24)}>上一页</Button><Button variant="ghost" disabled={busy||start+24>=all.length} onPress={()=>set(offset,start+24)}>下一页</Button></Row>:null}
    </Stack>}
  </Stack>
}
