import test from 'node:test'
import assert from 'node:assert/strict'
import {board,deviceKeys,paintPixels,target,template,templates,validPaint} from '../public/board.js'
import {createSessionManager,renderer} from '../playback.js'
import {makeBridge} from '../hardware.js'
import {EventEmitter} from 'node:events'
import {sampleCompositePoints,omenPoints} from '../public/engine.js'
import {msiPerKeyEntries} from '../drivers/msi.js'

const base={effect:5,time:0,speed:1,playing:true,palette:Array(256).fill([10,20,30])}
test('keyboard has unique physical keys, distinct numpad and four OMEN regions',()=>{
  assert.equal(new Set(board.map(k=>k.code)).size,board.length)
  assert.equal(board.filter(k=>k.pad&&k.row>0).length,17)
  assert.deepEqual(board.filter(k=>k.slot===0).map(k=>k.label),[...'QWERASDF'])
  for(const code of ['Enter','Backspace','NumpadEnter','Numpad5','ArrowUp','ShiftRight']){
    assert.equal(target(board.find(k=>k.code===code),'omen'),'z3')
  }
  for(let n=1;n<=8;n++){
    assert.equal(new Set(board.map(k=>target(k,String(n)))).size,n)
  }
})
test('photo templates preserve the orange inset and distinguish a shared edge from individual keys',()=>{
  const perKey=template('0',templates.find(t=>t.id==='snowGlow'))
  assert.equal(perKey.Numpad0,'#ffffff')
  assert.equal(perKey.Digit0,'#9045ff')
  assert.equal(perKey.Enter,'#176aff')
  assert.equal(perKey.KeyA,'#ff912e')
  const p=renderer()
  const paint={layout:'omen',colors:template('omen',templates.find(t=>t.id==='snowGlow'))}
  p.update({...base,paint},0)
  assert.deepEqual(p.colors(100),[[255,145,46],[255,25,57],[144,69,255],[255,255,255]])
  assert.equal(template('omen').z3,'#176aff')
  assert.deepEqual(p.snapshot(500).paint,paint)
  p.update({...base,brightness:.5,order:[2,1,0],paint},500)
  assert.deepEqual(p.colors(700)[0],[23,73,128])
  assert.deepEqual(p.colors(700)[3],[128,128,128])
  p.setManual(omenPoints.map(()=>[0,255,0]))
  assert.deepEqual(p.colors(1000)[3],[0,255,0])
  p.update(base,1500)
  assert.deepEqual(p.colors(1500)[3],[10,20,30])
})
test('Ember white and white boards with accent pads respect physical zone boundaries',()=>{
  const ember=templates.find(t=>t.id==='emberWhite')
  assert.deepEqual(template('omen',ember),{z0:'#ff1939',z1:'#ff912e',z2:'#ffffff',z3:'#ffffff'})
  const pads=templates.filter(t=>t.padOnly)
  assert.ok(pads.length>=4)
  for(const style of pads){
    const perKey=template('0',style)
    assert.deepEqual(template('omen',style),{z0:'#ffffff',z1:'#ffffff',z2:'#ffffff',z3:style.pad})
    for(const key of board){
      assert.equal(perKey[key.code],key.pad&&key.row>0?style.pad:'#ffffff')
    }
    for(let n=2;n<=8;n++){
      const zones=Object.values(template(String(n),style))
      assert.deepEqual(zones,[...Array(n-1).fill('#ffffff'),style.pad])
    }
  }
})
test('key names and hardware usages override spatial estimates, strips remain unmapped',()=>{
  const points=[[.5,.5],[.1,.5],[.8,.5],[.9,.5]]
  const {keyMap,approximate}=deviceKeys(points,{names:['Key Numpad 1','Key 1','Key W','Logo']})
  assert.deepEqual(keyMap,['Numpad1','Digit1','KeyW',null])
  assert.equal(approximate,false)
  const msi=deviceKeys(msiPerKeyEntries.map(k=>k.pos),{usages:msiPerKeyEntries.map(k=>k.code)})
  assert.equal(msi.keyMap[msiPerKeyEntries.findIndex(k=>k.code===89)],'Numpad1')
  const mapped=deviceKeys(board.map(k=>[k.x,k.y]))
  assert.equal(mapped.approximate,true)
  assert.deepEqual(mapped.keyMap,board.map(k=>k.code))
  const p=renderer({native:false,layout:'0',zoneCount:0,points,keyMap})
  p.update({...base,paint:{layout:'0',colors:{Numpad1:'#ffffff',KeyW:'#ff0000'}}},0)
  assert.deepEqual(p.colors(0),[[255,255,255],[10,20,30],[255,0,0],[10,20,30]])
})
test('fixed zones override animation, typing and audio while untouched zones keep rendering',()=>{
  const points=Array.from({length:4},(_,i)=>[(i+.5)/4,.5])
  const paint={layout:'4',colors:{z3:'#ffffff'}}
  const cfg={...base,effect:0,palette:base.palette.map((_,i)=>[i,0,i]),paint,
    overlay:{enabled:true,effect:20,color:[0,255,0]},audio:{enabled:true,mode:'spectrum'}}
  const p=renderer({native:false,points})
  p.update(cfg,0)
  p.setAudioState({bands:Array(8).fill(1),beatAt:0})
  p.hit({x:.8,y:.5},0)
  const first=p.colors(0)
  assert.deepEqual(first[3],[255,255,255])
  assert.deepEqual(p.colors(1300)[3],[255,255,255])
  assert.notDeepEqual(p.colors(1300)[0],first[0])
  const preview=sampleCompositePoints({...cfg,paintRgb:paintPixels(paint,['z0','z3'])},[[.1,.5],[.9,.5]],4,0,[])
  assert.deepEqual(preview[1],first[3])
})
test('OpenRGB session preserves distinct key colors across tray reattachment',async()=>{
  const frames=[]
  const leds=['Key W','Key 1','Key Numpad 1','Key Q','Key A','Key S','Key D','Key Enter','Key Numpad Enter'].map(name=>({name}))
  const sdk=Object.assign(new EventEmitter(),{
    isConnected:true,connect:async()=>{},disconnect(){},setCustomMode(){},
    getAllControllerData:async()=>[{type:5,deviceId:0,name:'RGB',leds,zones:[]}],
    updateLeds:(_,rgb)=>frames.push(rgb)
  })
  const bridge=makeBridge(()=>sdk)
  const [device]=await bridge.scan()
  const manager=createSessionManager({bridge})
  const attach=()=>{
    const client=Object.assign(new EventEmitter(),{readyState:1,ping(){},send(){},close(){this.emit('close')}})
    manager.attachClient(client)
    return client
  }
  const tab=attach()
  const paint={layout:'0',colors:{KeyW:'#ff0000',Numpad1:'#ffffff'}}
  try{
    tab.emit('message',JSON.stringify({id:device.id}))
    tab.emit('message',JSON.stringify({...base,type:'effect',paint}))
    tab.emit('message',JSON.stringify({type:'persist',enabled:true}))
    tab.close()
    const reopened=attach()
    reopened.emit('message',JSON.stringify({type:'attach'}))
    assert.deepEqual(manager.status().effect.paint,paint)
    assert.deepEqual(manager.status().device.keyMap,device.keyMap)
    assert.deepEqual(frames[0].slice(0,3),[
      {red:255,green:0,blue:0},{red:10,green:20,blue:30},{red:255,green:255,blue:255}
    ])
    reopened.close()
  }finally{
    await manager.stop()
    bridge.close()
  }
})

test('invalid key colors and mismatched layouts are rejected before rendering',()=>{
  const p=renderer()
  for(const paint of [
    {layout:'omen',colors:{z4:'#ffffff'}},{layout:'0',colors:{invalid:'#ffffff'}},
    {layout:'1',colors:{z0:42}},{layout:'omen',colors:{z0:'#123'}},
    {layout:'0',colors:[]},{layout:'9',colors:{}}
  ]){
    assert.equal(validPaint(paint),false)
    assert.throws(()=>p.update({...base,paint},0),/Invalid key colors/)
  }
  assert.throws(()=>p.update({...base,paint:{layout:'0',colors:{KeyA:'#ffffff'}}},0),/Invalid key colors/)
})
