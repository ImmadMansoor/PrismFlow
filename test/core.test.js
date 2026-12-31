import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {makeBridge,layout} from '../hardware.js'
import {zone,field,sampleVideo} from '../public/engine.js'

test('zone boundaries and ripple movement',()=>{
  assert.equal(zone(0,4),.125)
  assert.equal(zone(1,4),.875)
  assert.equal(zone(.21,1),.5)
  const hits=[{x:.125,y:.5,t:0}]
  const at=(x,t)=>field(1,x,.5,t,hits)
  assert.ok(at(.125,0)>at(.375,0))
  assert.ok(at(.375,.37)>at(.125,.37))
  assert.equal(at(.375,3),at(.125,3))
})
test('video samples retain left/right color differences',()=>{
  const data=[255,0,0,255,0,0,255,255]
  const tf={transform:(x,y)=>[x,y]}
  assert.deepEqual(sampleVideo(data,2,1,tf,.25,.5,.5),[255,0,0])
  assert.deepEqual(sampleVideo(data,2,1,tf,.75,.5,.5),[0,0,255])
})
const keyboard={deviceId:2,type:5,name:'Demo',leds:[{},{}],zones:[]}
test('OpenRGB reuses its LED storage and resets it when switching devices',async()=>{
  const snapshots=[],buffers=[]
  const sdk=Object.assign(new EventEmitter(),{
    connect:async()=>{},isConnected:true,disconnect(){},setCustomMode(){},
    getAllControllerData:async()=>[keyboard,{...keyboard,deviceId:3,leds:[{}]}],
    updateLeds(index,colors){buffers.push(colors);snapshots.push(structuredClone(colors))}
  })
  const bridge=makeBridge(()=>sdk)
  const [a,b]=await bridge.scan()
  bridge.send({id:a.id,colors:[[1,2,3],[4,5,6]]})
  bridge.send({id:a.id,colors:[[255,0,17],[13,47,81]]})
  bridge.send({id:b.id,colors:[[27,48,35]]})
  assert.equal(buffers[0],buffers[1])
  assert.notEqual(buffers[1],buffers[2])
  assert.deepEqual(snapshots[0][0],{red:1,green:2,blue:3})
  assert.deepEqual(snapshots[1][1],{red:13,green:47,blue:81})
  assert.deepEqual(snapshots[2],[{red:27,green:48,blue:35}])
  bridge.close()
})
test('LED order follows hardware matrix',()=>{
  assert.deepEqual(layout({...keyboard,zones:[{ledsCount:2,matrix:{keys:[[1,0]],height:1,width:2}}]}),[[.75,.5],[.25,.5]])
})
test('only selected keyboards can receive valid frames and hotplug invalidates selection',async()=>{
  const sdk=new EventEmitter(),writes=[]
  Object.assign(sdk,{connect:async()=>{},isConnected:true,disconnect(){},getAllControllerData:async()=>[{...keyboard,type:1},keyboard],
    setCustomMode:i=>writes.push(i),updateLeds:(i,colors)=>writes.push(colors)})
  const b=makeBridge(()=>sdk)
  const dev=await b.scan()
  assert.equal(dev.length,1)
  const {id}=dev[0],colors=[[255,0,1],[0,1,2]]
  assert.throws(()=>b.send({id:2,colors}))
  assert.throws(()=>b.send({id,colors:[[-1,2,3],[0,0,0]]}))
  assert.throws(()=>b.send({id,colors:[]}))
  assert.deepEqual(writes,[])
  b.send({id,colors});b.send({id,colors})
  assert.equal(writes.length,3)
  assert.equal(writes[0],2)
  assert.deepEqual(writes[1][0],{red:255,green:0,blue:1})
  sdk.emit('deviceListUpdated')
  assert.throws(()=>b.send({id,colors}))
})
