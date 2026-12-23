import { test } from "node:test";
import assert from "node:assert/strict";
import { skydiveRequests } from "../plugin/worker/skydive.mjs";

function harness(){
  let permitted = false, listener, wakes = 0, revocations = 0;
  const sent = [];
  const settings = {
    get: async key => key === "allowSkydive" && permitted,
    onDidChange: fn => { listener = fn; return () => { listener = null } }
  };
  let release;
  let delay = false;
  const sky = skydiveRequests({settings}, async () => ({
    revoke(){revocations++},
    async call(command, current){
      if(command.op==="connect")wakes++;
      if(delay)await new Promise(r=>{release=r});
      if(!current())return "unavailable";
      sent.push(command);
      return "ready";
    }
  }));
  return {
    request: (command, signal) => sky.request({kind:"skydive",command},signal),
    allow(value){ permitted=value; listener?.({key:"allowSkydive"}) },
    hold(){delay=true},
    release(){release()},
    dispose:sky.dispose,
    sent, counts:()=>[wakes,revocations]
  };
}
const connect={op:"connect",request:"request-001"};
const send={op:"send",request:"request-002",text:"检查文档"};
test("settings permission alone never starts the helper; only the explicit connect action can", async()=>{
  const app=harness();
  assert.equal((await app.request(connect)).error,"readOnly");
  app.allow(true);
  for(const command of [{op:"status"},send,{op:"continue",request:"request-003"}]){
    assert.deepEqual(await app.request(command),{skydive:"disconnected"});
  }
  assert.deepEqual(app.counts(),[0,0]);
  await app.request(connect);
  for(const bad of [{...send,key:"Enter"},{...send,text:"a\0b"},{...send,text:"a".repeat(4001)},{...send,op:"start"},{op:"status",target:"shell"}]){
    assert.equal((await app.request(bad)).error,"invalid");
  }
  assert.deepEqual(app.sent,[connect]);
  app.dispose();
  assert.deepEqual(app.counts(),[1,1]);
  assert.equal((await app.request(send)).error,"cancelled");
});
test("revocation, re-enable and panel abort do not revive a pending request",async()=>{
  for(const mode of ["off","stop","abort"]){
    const app=harness(),controller=new AbortController();
    app.allow(true);
    await app.request(connect);
    app.hold();
    const pending=app.request(send,controller.signal);
    await new Promise(r=>setImmediate(r));
    if(mode==="off"){app.allow(false);app.allow(true)}
    if(mode==="stop")app.dispose();
    if(mode==="abort")controller.abort();
    app.release();
    assert.deepEqual(await pending,{error:"cancelled"});
    assert.deepEqual(app.sent,[connect]);
    if(mode==="off")assert.deepEqual(await app.request({op:"status"}),{skydive:"disconnected"});
    app.dispose();
  }
});
