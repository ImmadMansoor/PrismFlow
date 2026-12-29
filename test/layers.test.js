import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {
  mixLinearRgb,
  sampleCompositeOmen,
  sampleCompositePoints,
  typingRipple,
  omenPoints
} from '../public/engine.js'
import {renderer,createSessionManager} from '../playback.js'
import {makeBridge} from '../hardware.js'

const violetPalette=Array.from({length:256},(_,i)=>[
  Math.round(52*i/255),
  Math.round(26*i/255),
  Math.round(120*i/255)
])

test('linear-RGB mixing preserves hue and bounds highlights under rapid typing',()=>{
  const base=[52,26,120]
  const ice=[87,249,255]
  for(const mode of ['screen','add','max','alpha']){
    const mixed=mixLinearRgb(base,ice,0.9,mode)
    assert.equal(mixed.length,3)
    assert.ok(mixed.every(v=>Number.isInteger(v)&&v>=0&&v<=255))
    assert.ok(mixed[1]>base[1],'green channel rises toward ice-blue in '+mode)
    assert.ok(mixed[2]>=base[2],'blue channel stays luminous in '+mode)
  }
  // Rapid burst on screen blend stays bounded and retains ice tint instead of clipping to [255,255,255].
  const burst=Array.from({length:12},(_,k)=>({slot:2,x:omenPoints[2][0],y:omenPoints[2][1],t:k*0.04}))
  const peak=sampleCompositeOmen({
    effect:5,
    palette:violetPalette,
    overlay:{enabled:true,effect:typingRipple,color:ice,strength:0.9,decay:1,blend:'screen'},
    brightness:0.9
  },0.44,burst)
  assert.ok(peak[2][1]>peak[2][0],'ice cyan remains tinted rather than pure white')
  assert.ok(peak[2][2]<=235,'master brightness caps final output cleanly')
})

test('preview and backend OMEN renderer match bit-for-bit on identical timed trace',()=>{
  const overlay={enabled:true,effect:typingRipple,color:[87,249,255],strength:0.85,decay:1.1,blend:'screen'}
  const order=[2,1,0]
  const brightness=0.8
  const cfg={effect:5,palette:violetPalette,overlay,brightness,order}
  const backend=renderer({native:true})
  backend.update({...cfg,speed:1,time:0,playing:true},0)

  const hitTimes=[{slot:0,ms:100},{slot:2,ms:450}]
  const previewHits=[]
  for(const ms of [0,100,220,355,450,600,900,1400]){
    for(const h of hitTimes){
      if(h.ms===ms){
        backend.hit(h.slot,ms)
        previewHits.push({slot:h.slot,x:omenPoints[h.slot][0],y:omenPoints[h.slot][1],t:ms/1000})
      }
    }
    const hw=backend.colors(ms)
    const ui=sampleCompositeOmen(cfg,ms/1000,previewHits)
    assert.deepEqual(hw,ui,`Mismatch at t=${ms}ms`)
  }
})

test('OpenRGB per-key device runs inside backend session manager with 2-layer composite and tray persistence',async()=>{
  const framesSent=[]
  const sdk=new EventEmitter()
  const mockBoard={
    deviceId:7,
    type:5,
    name:'Mock Per-Key 65%',
    leds:Array.from({length:6},()=>({})),
    zones:[{ledsCount:6,matrix:{width:3,height:2,keys:[[0,1,2],[3,4,5]]}}]
  }
  Object.assign(sdk,{
    connect:async()=>{},
    isConnected:true,
    disconnect(){sdk.isConnected=false},
    getAllControllerData:async()=>[mockBoard],
    setCustomMode(){},
    updateLeds(_idx,leds){framesSent.push(leds)}
  })
  const bridge=makeBridge(()=>sdk)
  const [dev]=await bridge.scan()
  assert.equal(dev.points.length,6)
  assert.equal(bridge.owns(dev.id),true)

  const dummyOmen={owns:()=>false,close:()=>{}}
  const mgr=createSessionManager({omen:dummyOmen,bridge})
  const ws=new EventEmitter()
  ws.readyState=1;ws.sent=[];ws.send=d=>ws.sent.push(d);ws.ping=()=>{};ws.close=()=>{ws.readyState=3;ws.emit('close')}
  mgr.attachClient(ws)
  ws.emit('message',JSON.stringify({id:dev.id,name:dev.name}))
  assert.equal(mgr.status().state,'streaming')
  assert.equal(mgr.status().device.native,false)

  ws.emit('message',JSON.stringify({type:'persist',enabled:true}))
  ws.emit('message',JSON.stringify({
    type:'effect',
    effect:5,
    speed:1,
    time:0,
    playing:true,
    brightness:0.9,
    order:[0,1,2],
    overlay:{enabled:true,effect:6,color:[87,249,255],strength:0.9,decay:1,blend:'screen'},
    palette:violetPalette
  }))
  ws.emit('message',JSON.stringify({type:'hit',x:0.16,y:0.25,slot:0}))
  await new Promise(r=>setTimeout(r,80))
  assert.ok(framesSent.length>=1,'OpenRGB backend sent live frames')
  assert.equal(framesSent[0].length,6)

  // Closing the UI with persistInTray=true keeps OpenRGB streaming cleanly.
  ws.close()
  await new Promise(r=>setTimeout(r,60))
  assert.equal(mgr.status().state,'streaming')
  const countBeforeStop=framesSent.length
  const stopped=await mgr.stop({fallbackColor:[10,20,30],reason:'user_stop'})
  assert.equal(stopped.state,'released')
  assert.equal(stopped.fallbackApplied,true)
  assert.equal(framesSent.length,countBeforeStop+1)
  assert.deepEqual(framesSent.at(-1)[0],{red:10,green:20,blue:30})
})

test('sampleCompositePoints produces spatially varying per-key output',()=>{
  const points=[[0.1,0.5],[0.5,0.5],[0.9,0.5]]
  const out=sampleCompositePoints({
    effect:5,
    palette:violetPalette,
    overlay:{enabled:true,effect:6,color:[87,249,255],strength:1,decay:1,blend:'screen'},
    brightness:1
  },points,0,0.02,[{x:0.1,y:0.5,t:0}])
  assert.ok(out[0][1]>out[2][1],'left key near hit glows brighter than right key')
})
