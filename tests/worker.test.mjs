import {test} from 'node:test'
import assert from 'node:assert/strict'
import {register} from '../plugin/worker/main.mjs'
test('fail closed on stale ids, unexpected commands, disabled writes and deactivation',async()=>{
  let handle,enabled=false
  const calls=[]
  const dispose=register({settings:{get:async()=>enabled},panels:{handle:(name,fn)=>{handle=fn}}},async()=>({
    catalog:async()=>({projects:[{id:'p',revision:'expected',name:'Test'}],threads:[{id:'allowed'}]}),
    read:async id=>({sides:[],id}),
    send:async id=>{calls.push(id);return {status:'ok',id}},
    start:async p=>{calls.push(p);return {status:'ok',id:'new'}}
  }))
  await handle({kind:'list'})
  const send={kind:'send',text:'test',id:'allowed'}
  assert.deepEqual(await handle(send),{error:'readOnly'})
  enabled=true
  assert.deepEqual(await handle({...send,id:'unlisted'}),{error:'stale'})
  assert.deepEqual(await handle({...send,text:'/compact'}),{error:'invalid'})
  assert.deepEqual(await handle({kind:'create',text:'t',project:'unknown'}),{error:'stale'})
  assert.deepEqual(await handle(send),{id:'allowed'})
  await handle({kind:'create',text:'t',project:'p',revision:'fake'})
  dispose()
  assert.ok((await handle(send)).error)
  assert.deepEqual(calls,['allowed',{id:'p',revision:'expected',name:'Test'}])
})
