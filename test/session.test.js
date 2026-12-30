import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {makeOmen} from '../omen.js'
import {createSessionManager,renderer} from '../playback.js'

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

test('tray disconnect clears stale focus, isolates preview sockets, and deduplicates focus handoff',async()=>{
  const {omen}=mockOmenDevice()
  const dev=omen.scan()
  const frames=[]
  const worker=mockWorker()
  const origPost=worker.postMessage
  worker.postMessage=msg=>{
    if(msg?.type==='frame'){
      frames.push(msg.colors)
      setImmediate(()=>worker.emit('message',{type:'ready'}))
      return
    }
    origPost(msg)
  }

  let pulseFn=null
  let starts=0
  const mgr=createSessionManager({
    omen,
    spawnWorker:()=>worker,
    startActivity:(pulse,ready,failed)=>{
      starts++
      if(starts===1){
        setImmediate(failed)
        return ()=>{}
      }
      pulseFn=pulse
      setImmediate(ready)
      return ()=>{pulseFn=null}
    }
  })

  const blackPalette=Array.from({length:256},()=>[0,0,0])
  const solidBlackTyping={
    type:'effect',
    effect:5,
    speed:1,
    time:0,
    playing:true,
    reset:true,
    brightness:0.9,
    colors:{a:'#000000',b:'#1a0f3d'},
    order:[0,1,2],
    overlay:{enabled:true,effect:20,color:[215,249,255],strength:0.9,decay:1,blend:'screen'},
    audio:null,
    palette:blackPalette
  }

  const studio=mockWs()
  mgr.attachClient(studio)
  studio.emit('message',JSON.stringify({id:dev.id,name:dev.name}))
  studio.emit('message',JSON.stringify(solidBlackTyping))
  studio.emit('message',JSON.stringify({type:'focus',focused:true}))
  studio.emit('message',JSON.stringify({type:'persist',enabled:true}))

  // First helper start fails -> transitions to 'error', Retry succeeds -> 'on'
  studio.emit('message',JSON.stringify({type:'activity',enabled:true}))
  await new Promise(r=>setTimeout(r,20))
  assert.equal(mgr.status().activity,'error')

  studio.emit('message',JSON.stringify({type:'activity',enabled:true}))
  await new Promise(r=>setTimeout(r,20))
  assert.equal(mgr.status().activity,'on')
  assert.equal(mgr.status().focused,true)

  // Snapshot retains full preset colors + overlay for lossless reattach
  const snap=mgr.status().effect
  assert.deepEqual(snap.colors,{a:'#000000',b:'#1a0f3d'})
  assert.equal(snap.overlay.enabled,true)
  assert.deepEqual(snap.overlay.color,[215,249,255])

  // Audio-preview-only socket sends audio-sub only (never joins controllers or focus)
  const preview=mockWs()
  mgr.attachClient(preview)
  preview.emit('message',JSON.stringify({type:'audio-sub',enabled:true}))
  assert.equal(mgr.status().focused,true)

  // Closing the focused studio window to tray MUST clear focused -> false
  studio.close()
  await new Promise(r=>setTimeout(r,40))
  assert.equal(mgr.status().state,'streaming')
  assert.equal(mgr.status().focused,false)

  // Helper pulse while in tray lights up the black-base typing overlay!
  const beforeTrayPulse=frames.length
  pulseFn()
  await new Promise(r=>setTimeout(r,50))
  const litTray=frames.slice(beforeTrayPulse).filter(f=>f.some(rgb=>rgb[0]>20||rgb[1]>20||rgb[2]>20))
  assert.ok(litTray.length>=1,'Expected tray-mode helper pulse to illuminate keyboard')
  assert.ok(litTray[0][2][0]>100,'Background pulse should originate in center zone (slot 2)')

  // Two Studios: closing one preserves the other's focus and active session
  const studioA=mockWs()
  const studioB=mockWs()
  mgr.attachClient(studioA)
  mgr.attachClient(studioB)
  studioA.emit('message',JSON.stringify({type:'attach'}))
  studioB.emit('message',JSON.stringify({type:'attach'}))
  studioA.emit('message',JSON.stringify({type:'focus',focused:true}))
  studioB.emit('message',JSON.stringify({type:'focus',focused:true}))
  studioA.emit('message',JSON.stringify({type:'persist',enabled:false}))
  studioA.close()
  await new Promise(r=>setTimeout(r,30))
  assert.equal(mgr.status().state,'streaming')
  assert.equal(mgr.status().focused,true)

  // Closing the last controlling Studio with persistInTray=false MUST release even with audio preview still open!
  studioB.close()
  await new Promise(r=>setTimeout(r,40))
  assert.equal(mgr.status().state,'released')
  assert.equal(mgr.status().lastRelease?.reason,'ui_disconnect')

  preview.close()
})

test('focus-handoff deduplication matches single-hit reference in both event orders and keeps distinct presses',async()=>{
  const blackPalette=Array.from({length:256},()=>[0,0,0])
  const preset={
    effect:5,
    speed:1,
    time:0,
    playing:true,
    reset:true,
    brightness:1,
    order:[0,1,2],
    overlay:{enabled:true,effect:20,color:[255,255,255],strength:1,decay:1,blend:'screen'},
    audio:null,
    palette:blackPalette
  }

  // Single-hit reference renderer: exactly one hit on slot 0 at t=1000
  const ref=renderer({native:true,layout:'omen'})
  ref.update(preset,1000)
  ref.hit(0,1000,{source:'ui'})
  const refFrameAtStart=ref.colors(1000)
  const refFrameAtTravel=ref.colors(1255)
  assert.equal(refFrameAtStart[0][0],255)
  assert.equal(refFrameAtStart[2][0],0)

  // Order A: helper pulse at slot 2 followed 20ms later by UI hit on slot 0 -> upgrades to single slot-0 hit
  const orderA=renderer({native:true,layout:'omen'})
  orderA.update(preset,1000)
  orderA.hit(2,1000,{source:'helper'})
  orderA.hit(0,1020,{source:'ui',replaceRecentHelperMs:90})
  assert.deepEqual(orderA.colors(1020),refFrameAtStart)
  assert.deepEqual(orderA.colors(1275),refFrameAtTravel)

  // Order B (session manager): UI hit on slot 0 followed within <90ms by late helper pulse -> late pulse ignored
  const {omen}=mockOmenDevice()
  const dev=omen.scan()
  const frames=[]
  const worker=mockWorker()
  const origPost=worker.postMessage
  worker.postMessage=msg=>{
    if(msg?.type==='frame'){
      frames.push(msg.colors)
      setImmediate(()=>worker.emit('message',{type:'ready'}))
      return
    }
    origPost(msg)
  }
  let pulseFn=null
  const mgr=createSessionManager({
    omen,
    spawnWorker:()=>worker,
    startActivity:(pulse,ready)=>{pulseFn=pulse;setImmediate(ready);return ()=>{pulseFn=null}}
  })
  const ws=mockWs()
  mgr.attachClient(ws)
  ws.emit('message',JSON.stringify({id:dev.id,name:dev.name}))
  ws.emit('message',JSON.stringify({type:'effect',...preset}))
  ws.emit('message',JSON.stringify({type:'activity',enabled:true}))
  await new Promise(r=>setTimeout(r,30))

  // Clean empty history: UI hit(slot 0), immediately unfocus + late helper pulse within <90ms
  const beforeOrderB=frames.length
  ws.emit('message',JSON.stringify({type:'hit',slot:0,x:0.19,y:0.4}))
  ws.emit('message',JSON.stringify({type:'focus',focused:false}))
  pulseFn() // arrives <90ms after UI hit -> must be ignored so slot 2 stays dark at start!
  await new Promise(r=>setTimeout(r,20))
  const firstFrame=frames[beforeOrderB]
  assert.ok(firstFrame,'Expected frame from UI hit')
  assert.deepEqual(firstFrame,refFrameAtStart,'Late helper pulse must not add a second center-zone hit')

  // Distinct press outside 90ms merge window (>120ms later) MUST trigger a second center-zone hit!
  await new Promise(r=>setTimeout(r,130))
  const beforeSecondPress=frames.length
  pulseFn()
  await new Promise(r=>setTimeout(r,60))
  const secondFrames=frames.slice(beforeSecondPress)
  assert.ok(secondFrames.some(f=>f[2][0]>200),'Distinct press outside 90ms window must trigger center-zone hit')

  await mgr.stop({reason:'cleanup'})
  ws.close()
})
