import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {makeOmen} from '../omen.js'
import {createSessionManager} from '../playback.js'

function mockOmenDevice({failRelease=false}={}){
  const writes=[]
  const profile={usagePage:89,usage:1,vendorId:1121,productId:3,path:'abc#HID_DEVICE_SYSTEM_VHF#test'}
  class HID{
    getFeatureReport(){const a=Buffer.alloc(51);a[0]=1;a[1]=4;a[15]=1;return a}
    sendFeatureReport(bytes){
      writes.push(bytes)
      if(failRelease&&bytes[0]===6&&bytes[1]===1)throw Error('HID release failed')
      return bytes.length
    }
    close(){writes.push('closed')}
  }
  return {omen:makeOmen({devices:()=>[profile],HID}),writes}
}

function mockWorker({releaseOk=true,hangRelease=false}={}){
  const w=new EventEmitter()
  w.messages=[]
  w.terminated=false
  w.postMessage=msg=>{
    w.messages.push(msg)
    if(msg?.type==='stop'){
      if(hangRelease)return
      setImmediate(()=>w.emit('message',{
        type:'released',
        ok:releaseOk,
        fallbackApplied:Boolean(msg.fallbackColor),
        error:releaseOk?null:'HID write blocked'
      }))
    }
  }
  w.terminate=()=>{w.terminated=true}
  setImmediate(()=>w.emit('message',{type:'ready'}))
  return w
}

function mockWs(){
  const ws=new EventEmitter()
  ws.readyState=1
  ws.sent=[]
  ws.send=data=>ws.sent.push(data)
  ws.ping=()=>{}
  ws.close=()=>{ws.readyState=3;ws.emit('close')}
  ws.terminate=()=>{ws.readyState=3;ws.emit('close')}
  return ws
}

test('omen.close reports release status and optional fallback color',()=>{
  const {omen,writes}=mockOmenDevice()
  const dev=omen.scan()
  omen.send({id:dev.id,colors:[[1,2,3],[4,5,6],[7,8,9],[10,11,12]]})
  const res=omen.close({fallbackColor:[20,40,60]})
  assert.deepEqual(res,{released:true,fallbackApplied:true,error:null})
  assert.deepEqual(writes.map(w=>w==='closed'?w:w[0]),[6,4,4,6,'closed'])
  assert.deepEqual([...writes[2].slice(19,22)],[20,40,60])

  const bad=mockOmenDevice({failRelease:true})
  const d2=bad.omen.scan()
  bad.omen.send({id:d2.id,colors:[[1,2,3],[4,5,6],[7,8,9],[10,11,12]]})
  const r2=bad.omen.close()
  assert.equal(r2.released,false)
  assert.match(r2.error,/HID release failed/)
})

test('session manager confirms release and tears down background activity listener',async()=>{
  const {omen}=mockOmenDevice()
  const dev=omen.scan()
  let activityStops=0
  const worker=mockWorker({releaseOk:true})
  const mgr=createSessionManager({
    omen,
    spawnWorker:()=>worker,
    startActivity:(pulse,ready)=>{
      setImmediate(ready)
      return ()=>{activityStops++}
    }
  })
  const ws=mockWs()
  mgr.attachClient(ws)
  ws.emit('message',JSON.stringify({id:dev.id,name:dev.name}))
  assert.equal(mgr.status().state,'streaming')
  ws.emit('message',JSON.stringify({type:'activity',enabled:true}))
  await new Promise(r=>setImmediate(r))
  assert.equal(mgr.status().activity,'on')

  const result=await mgr.stop({fallbackColor:[10,20,30],reason:'user_stop'})
  assert.equal(result.state,'released')
  assert.equal(result.ok,true)
  assert.equal(result.fallbackApplied,true)
  assert.equal(activityStops,1)
  assert.equal(mgr.status().state,'released')
  assert.equal(mgr.busy(),false)
  ws.close()
})

test('session manager marks release_unconfirmed on worker timeout',async()=>{
  const {omen}=mockOmenDevice()
  const dev=omen.scan()
  const worker=mockWorker({hangRelease:true})
  const mgr=createSessionManager({
    omen,
    spawnWorker:()=>worker,
    releaseTimeoutMs:60
  })
  mgr.start(dev.id,{name:dev.name})
  const result=await mgr.stop({reason:'user_stop'})
  assert.equal(result.state,'release_unconfirmed')
  assert.equal(result.ok,false)
  assert.equal(worker.terminated,true)
  assert.equal(mgr.status().state,'release_unconfirmed')
})

test('disconnect releases by default, persists only when persistInTray is enabled',async()=>{
  const {omen:omen1}=mockOmenDevice()
  const dev1=omen1.scan()
  const mgr1=createSessionManager({omen:omen1,spawnWorker:()=>mockWorker()})
  const ws1=mockWs()
  mgr1.attachClient(ws1)
  ws1.emit('message',JSON.stringify({id:dev1.id}))
  assert.equal(mgr1.status().state,'streaming')
  ws1.close()
  await new Promise(r=>setTimeout(r,30))
  assert.equal(mgr1.status().state,'released')

  const {omen:omen2}=mockOmenDevice()
  const dev2=omen2.scan()
  const mgr2=createSessionManager({omen:omen2,spawnWorker:()=>mockWorker()})
  const ws2=mockWs()
  mgr2.attachClient(ws2)
  ws2.emit('message',JSON.stringify({id:dev2.id}))
  ws2.emit('message',JSON.stringify({type:'persist',enabled:true}))
  ws2.close()
  await new Promise(r=>setTimeout(r,30))
  assert.equal(mgr2.status().state,'streaming')

  const ws3=mockWs()
  mgr2.attachClient(ws3)
  ws3.emit('message',JSON.stringify({type:'attach'}))
  const last=JSON.parse(ws3.sent.at(-1))
  assert.equal(last.type,'status')
  assert.equal(last.state,'streaming')
  assert.equal(last.persistInTray,true)
  await mgr2.stop({reason:'cleanup'})
  ws3.close()
})
