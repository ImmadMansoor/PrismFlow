import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {makeOmen} from '../omen.js'
import {createSessionManager,renderer} from '../playback.js'
import {tapShift,splitFlip,colorRipple,tapPalette,sampleCompositeOmen} from '../public/engine.js'

function mockOmenDevice({failRelease=false,failFallback=false}={}){
  const writes=[]
  const profile={usagePage:89,usage:1,vendorId:1121,productId:3,path:'abc#HID_DEVICE_SYSTEM_VHF#test'}
  class HID{
    getFeatureReport(){const a=Buffer.alloc(51);a[0]=1;a[1]=4;a[15]=1;return a}
    sendFeatureReport(bytes){
      writes.push(bytes)
      if(failFallback&&writes.length===3)throw Error('fallback failed')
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

  const partial=mockOmenDevice({failFallback:true})
  const device=partial.omen.scan()
  partial.omen.send({id:device.id,colors:Array(4).fill([1,2,3])})
  assert.deepEqual(partial.omen.close({fallbackColor:[9,8,7]}),{released:true,fallbackApplied:false,error:'fallback failed'})
  assert.deepEqual(partial.writes.at(-2).slice(0,2),[6,1])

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

test('switching to manual video stops audio and releases on disconnect even with tray persistence',async()=>{
  const {omen}=mockOmenDevice()
  const dev=omen.scan()
  let captures=0
  const mgr=createSessionManager({
    omen,spawnWorker:()=>mockWorker(),
    startAudio:()=>{captures++;return ()=>{captures--}}
  })
  const ws=mockWs()
  mgr.attachClient(ws)
  const send=msg=>ws.emit('message',JSON.stringify(msg))
  send({id:dev.id})
  send({type:'effect',effect:0,time:0,speed:1,playing:true,
    palette:Array(256).fill([12,34,56]),audio:{enabled:true}})
  send({type:'persist',enabled:true})
  assert.equal(captures,1)
  mgr.setPlaying(false)
  const status=JSON.parse(ws.sent.at(-1))
  assert.equal(status.transportChanged,true)
  assert.equal(status.playing,false)
  send({type:'manual',colors:Array(4).fill([0,0,0])})
  assert.equal(captures,0)
  ws.close()
  assert.equal(mgr.status().state,'releasing')
  await mgr.stop()
  assert.equal(mgr.status().state,'released')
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

test('playback owns hitCount across pause-resume, settings updates, manual resume, and background sync',async()=>{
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
  const pal=Array.from({length:256},(_,n)=>[n,n,n])
  const redBlue={a:'#ff1e3c',b:'#1e7bff'}
  const ws=mockWs()
  mgr.attachClient(ws)
  ws.emit('message',JSON.stringify({id:dev.id,name:dev.name}))
  ws.emit('message',JSON.stringify({type:'focus',focused:true}))
  ws.emit('message',JSON.stringify({type:'activity',enabled:true}))
  await new Promise(r=>setTimeout(r,20))

  // 1) Pause Split flip -> wait -> resume + single press MUST advance hitCount from 0 to 1 (NOT 2!)
  const splitBase={
    type:'effect',effect:splitFlip,speed:1,time:0,playing:true,reset:true,brightness:1,
    colors:redBlue,hitCount:0,order:[0,1,2],overlay:null,audio:null,palette:pal
  }
  ws.emit('message',JSON.stringify(splitBase))
  ws.emit('message',JSON.stringify({...splitBase,playing:false,reset:false}))
  await new Promise(r=>setTimeout(r,20))
  // Even if a client sends a stale/optimistic hitCount on resume, non-reset update MUST NOT advance hitCount
  ws.emit('message',JSON.stringify({...splitBase,playing:true,reset:false,hitCount:1}))
  ws.emit('message',JSON.stringify({type:'hit',slot:0,x:0.19,y:0.4}))
  assert.equal(mgr.status().effect.hitCount,1)
  const ack1=ws.sent.map(s=>{try{return JSON.parse(s)}catch{return null}}).filter(m=>m?.type==='hit-ack').at(-1)
  assert.deepEqual(ack1,{type:'hit-ack',effect:splitFlip,hitCount:1})

  // 2) Settings change (brightness) immediately followed by one key -> advances once (1 -> 2)
  ws.emit('message',JSON.stringify({...splitBase,brightness:0.8,reset:false,hitCount:99}))
  ws.emit('message',JSON.stringify({type:'hit',slot:2,x:0.54,y:0.5}))
  assert.equal(mgr.status().effect.hitCount,2)

  // 3) Check zones (manual frame) -> Resume effect (non-reset update) preserves hitCount = 2
  ws.emit('message',JSON.stringify({type:'manual',colors:[[200,0,0],[0,200,0],[0,0,200],[150,150,150]]}))
  ws.emit('message',JSON.stringify({...splitBase,brightness:1,reset:false}))
  assert.equal(mgr.status().effect.hitCount,2)

  // 4) Background All apps typing: 1 press then focus return syncs authoritative count (2 -> 3), then foreground press -> 4
  await new Promise(r=>setTimeout(r,110)) // clear 90ms handoff dedupe window from step 2's UI hit
  ws.emit('message',JSON.stringify({type:'focus',focused:false}))
  ws.sent.length=0
  pulseFn()
  assert.equal(mgr.status().effect.hitCount,3)
  ws.emit('message',JSON.stringify({type:'focus',focused:true}))
  const syncAfter1=ws.sent.map(s=>{try{return JSON.parse(s)}catch{return null}}).filter(m=>m?.type==='sync').at(-1)
  assert.deepEqual(syncAfter1,{type:'sync',effect:splitFlip,hitCount:3})
  await new Promise(r=>setTimeout(r,110)) // clear 90ms dedupe window
  ws.emit('message',JSON.stringify({type:'hit',slot:0,x:0.19,y:0.4}))
  assert.equal(mgr.status().effect.hitCount,4)

  // 5) Color-cycle ripple: 3 background presses then focus return -> next foreground press emits color index 3 (4th hue)
  ws.emit('message',JSON.stringify({...splitBase,effect:colorRipple,reset:true,hitCount:0}))
  ws.emit('message',JSON.stringify({type:'focus',focused:false}))
  await new Promise(r=>setTimeout(r,110)) // clear 90ms handoff dedupe window from step 4's UI hit
  for(let k=0;k<3;k++){
    pulseFn()
    await new Promise(r=>setTimeout(r,15))
  }
  assert.equal(mgr.status().effect.hitCount,3)
  ws.sent.length=0
  ws.emit('message',JSON.stringify({type:'focus',focused:true}))
  const syncAfter3=ws.sent.map(s=>{try{return JSON.parse(s)}catch{return null}}).filter(m=>m?.type==='sync').at(-1)
  assert.deepEqual(syncAfter3,{type:'sync',effect:colorRipple,hitCount:3})
  await new Promise(r=>setTimeout(r,110))
  ws.emit('message',JSON.stringify({type:'hit',slot:0,x:0.19,y:0.4}))
  assert.equal(mgr.status().effect.hitCount,4)
  // Preview using authoritative hitCount=4 matches tapPalette[3] (neon violet) on the new foreground ripple
  const previewSample=sampleCompositeOmen({effect:colorRipple,palette:pal,brightness:1},5.0,[{slot:0,x:0.19,y:0.4,t:5.0,seq:4}])
  assert.ok(previewSample[0][2]>200&&previewSample[0][0]>140,`Expected violet (tapPalette[3]) on 4th press, got ${JSON.stringify(previewSample[0])}`)

  // 6) Tap color shift pause -> resume + 1 press settles on tapPalette[1] (blue), NOT tapPalette[2] (cyan)
  const p=renderer()
  p.update({...splitBase,effect:tapShift,reset:true,hitCount:0},0)
  p.update({...splitBase,effect:tapShift,playing:false,reset:false},100)
  p.update({...splitBase,effect:tapShift,playing:true,reset:false,hitCount:1},500)
  p.hit(0,500)
  p.colors(500)
  assert.equal(p.snapshot(3000).hitCount,1)
  assert.deepEqual(p.colors(3000)[0],tapPalette[1])

  await mgr.stop({reason:'cleanup'})
  ws.close()
})

test('preview sockets never receive typing status/sync/activity and rejected hits still ack cleanly',async()=>{
  const {omen}=mockOmenDevice()
  const dev=omen.scan()
  const worker=mockWorker()
  let pulseFn=null
  const mgr=createSessionManager({
    omen,
    spawnWorker:()=>worker,
    startActivity:(pulse,ready)=>{pulseFn=pulse;setImmediate(ready);return ()=>{pulseFn=null}}
  })
  const pal=Array.from({length:256},(_,n)=>[n,n,n])
  const splitBase={
    type:'effect',effect:splitFlip,speed:1,time:0,playing:true,reset:true,brightness:1,
    colors:{a:'#ff1e3c',b:'#1e7bff'},hitCount:0,order:[0,1,2],overlay:null,audio:null,palette:pal
  }

  // Two controlling Studios + one preview-only socket (retained from connection onward!)
  const studio1=mockWs()
  const studio2=mockWs()
  const preview=mockWs()
  mgr.attachClient(studio1)
  studio1.emit('message',JSON.stringify({id:dev.id,name:dev.name}))
  studio1.emit('message',JSON.stringify(splitBase))
  mgr.attachClient(studio2)
  studio2.emit('message',JSON.stringify({type:'attach'}))

  // Connect preview AFTER session started, test explicit preview attach + audio-sub
  mgr.attachClient(preview)
  preview.emit('message',JSON.stringify({type:'attach',role:'preview'}))
  preview.emit('message',JSON.stringify({type:'audio-sub',enabled:false}))

  // Enable activity -> helper startup, one helper pulse while unfocused, then disable activity
  studio1.emit('message',JSON.stringify({type:'activity',enabled:true}))
  await new Promise(r=>setTimeout(r,20))
  studio1.sent.length=0
  studio2.sent.length=0

  pulseFn()
  const s1Sync=studio1.sent.map(s=>{try{return JSON.parse(s)}catch{return s}}).filter(m=>m?.type==='sync')
  const s2Sync=studio2.sent.map(s=>{try{return JSON.parse(s)}catch{return s}}).filter(m=>m?.type==='sync')
  assert.deepEqual(s1Sync,[{type:'sync',effect:splitFlip,hitCount:1}])
  assert.deepEqual(s2Sync,[{type:'sync',effect:splitFlip,hitCount:1}])

  // Foreground hit from studio1 -> sender gets 1 hit-ack, peer studio2 gets 1 sync, preview gets NONE
  await new Promise(r=>setTimeout(r,110))
  studio1.sent.length=0
  studio2.sent.length=0
  studio1.emit('message',JSON.stringify({type:'hit',slot:0,x:0.19,y:0.4}))
  const s1Acks=studio1.sent.map(s=>{try{return JSON.parse(s)}catch{return s}}).filter(m=>m?.type==='hit-ack')
  const s1OwnSync=studio1.sent.map(s=>{try{return JSON.parse(s)}catch{return s}}).filter(m=>m?.type==='sync')
  const s2PeerSync=studio2.sent.map(s=>{try{return JSON.parse(s)}catch{return s}}).filter(m=>m?.type==='sync')
  assert.deepEqual(s1Acks,[{type:'hit-ack',effect:splitFlip,hitCount:2}])
  assert.equal(s1OwnSync.length,0)
  assert.deepEqual(s2PeerSync,[{type:'sync',effect:splitFlip,hitCount:2}])

  // Helper pulse while in manual mode or paused is rejected -> ZERO spurious syncs
  studio1.emit('message',JSON.stringify({type:'manual',colors:[[200,0,0],[0,200,0],[0,0,200],[150,150,150]]}))
  await new Promise(r=>setTimeout(r,110))
  studio1.sent.length=0
  studio2.sent.length=0
  pulseFn()
  assert.equal(studio1.sent.filter(s=>s.includes('"sync"')).length,0)
  assert.equal(studio2.sent.filter(s=>s.includes('"sync"')).length,0)
  assert.equal(mgr.status().effect.hitCount,2)

  // Rejected foreground hit (in manual mode) still replies with authoritative hit-ack (no peer sync),
  // followed by resume + accepted hit advancing once (2 -> 3)
  studio1.emit('message',JSON.stringify({type:'hit',slot:0,x:0.19,y:0.4}))
  const rejectedAcks=studio1.sent.map(s=>{try{return JSON.parse(s)}catch{return s}}).filter(m=>m?.type==='hit-ack')
  assert.deepEqual(rejectedAcks,[{type:'hit-ack',effect:splitFlip,hitCount:2}])
  assert.equal(studio2.sent.filter(s=>s.includes('"sync"')).length,0)

  // Also verify invalid foreground hit payload does not increment sequence and still acks cleanly
  studio1.emit('message',JSON.stringify({...splitBase,reset:false}))
  studio1.sent.length=0
  studio2.sent.length=0
  studio1.emit('message',JSON.stringify({type:'hit',slot:99}))
  const invalidAcks=studio1.sent.map(s=>{try{return JSON.parse(s)}catch{return s}}).filter(m=>m?.type==='hit-ack')
  assert.deepEqual(invalidAcks,[{type:'hit-ack',effect:splitFlip,hitCount:2}])
  assert.equal(studio2.sent.filter(s=>s.includes('"sync"')).length,0)

  // Next valid press advances cleanly to 3
  studio1.sent.length=0
  studio2.sent.length=0
  studio1.emit('message',JSON.stringify({type:'hit',slot:1,x:0.1,y:0.76}))
  assert.equal(mgr.status().effect.hitCount,3)
  assert.deepEqual(studio1.sent.map(s=>JSON.parse(s)).filter(m=>m.type==='hit-ack'),[{type:'hit-ack',effect:splitFlip,hitCount:3}])
  assert.deepEqual(studio2.sent.map(s=>JSON.parse(s)).filter(m=>m.type==='sync'),[{type:'sync',effect:splitFlip,hitCount:3}])

  // Turn activity off and shut down -> preview socket must NEVER have received status, sync, activity, or hitCount!
  studio1.emit('message',JSON.stringify({type:'activity',enabled:false}))
  await mgr.stop({reason:'cleanup'})

  for(const raw of preview.sent){
    assert.ok(!String(raw).includes('activity-ready'),'preview must not receive activity-ready')
    assert.ok(!String(raw).includes('activity-error'),'preview must not receive activity-error')
    assert.ok(!String(raw).includes('hitCount'),'preview must not receive hitCount')
    const parsed=JSON.parse(raw)
    assert.equal(parsed.type,'audio-status','preview may only receive audio-status/audio, got '+parsed.type)
    assert.equal('activity' in parsed,false,'preview must not receive activity field')
  }

  studio1.close()
  studio2.close()
  preview.close()
})
