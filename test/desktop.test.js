import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {desktopConfig,desktopController} from '../desktop.js'
import {createSessionManager} from '../playback.js'
import {board,template,templates} from '../public/board.js'
import {effects,omenPoints} from '../public/engine.js'
import {warmVivid,balanceKey} from '../public/balance.js'

const device={id:'test',layout:'omen',name:'HP OMEN · 4 zones',driver:'hp-omen',canCalibrate:true,points:omenPoints}
const request={cmd:'apply',effect:5,preset:12,playing:true,brightness:85}
test('native controls use the studio key positions, palettes and templates for every layout',async()=>{
  const panel=desktopController({desktopEffect(){}},tmpdir())
  const {keys,presets}=await panel.command({cmd:'catalog'})
  assert.equal(keys.length,board.length)
  assert.equal(presets.length,15)
  for(const [i,k] of keys.entries()){
    for(const b of keys.slice(i+1)){
      const dx=Math.abs(b.x-k.x)*19.3,dy=Math.abs(b.y-k.y)*6
      assert.ok(dx>=(k.width+b.width)/2-1e-6||dy>=(k.height+b.height)/2-1e-6,k.label+' overlaps '+b.label)
    }
  }
  for(const layout of ['omen','0','1','2','3','4','5','6','7','8']){
    const d={...device,layout}
    await panel.command({cmd:'scan'},async()=>[d])
    for(const [preset,style] of templates.entries()){
      const cfg=desktopConfig({...request,preset},d)
      assert.deepEqual(cfg.paint,{layout,colors:template(layout,style)})
    }
    for(const effect of effects.keys()){
      const frame=await panel.command({...request,effect,preset:-1,id:d.id})
      assert.equal(frame.rgb.length,board.length)
      assert.ok(frame.rgb.every(n=>Number.isInteger(n)&&n>=0&&n<=0xffffff))
      assert.equal(frame.moving,effect!==5&&effect!==22)
    }
  }
})

test('native streaming keeps corrections during pause, resumes, hands off and releases',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'prism-quick-'))
  const frames=[]
  const manager=createSessionManager({
    native:{owns:id=>id===device.id,get:()=>device,close(){}},
    spawnWorker(){
      const w=new EventEmitter()
      const send=msg=>setImmediate(()=>w.emit('message',msg))
      w.postMessage=msg=>{
        if(msg.type==='stop')send({type:'released',ok:true})
        else {frames.push(msg.colors);send({type:'ready'})}
      }
      send({type:'ready'})
      return w
    }
  })
  t.after(async()=>{await manager.stop();await rm(dir,{recursive:true,force:true})})
  const panel=desktopController(manager,dir)
  await panel.saveProfiles({[balanceKey(device)]:warmVivid,order:[0,1,2]})
  await panel.command({cmd:'catalog'})
  await assert.rejects(panel.command({...request,id:'unknown',connect:true}),/Scan again/)
  await panel.command({cmd:'scan'},async()=>[device])
  const run={...request,id:device.id}
  const frame=await panel.command({...run,connect:true})
  assert.equal(frame.moving,false)
  assert.equal(frame.calibrated,true)
  await wait(125)
  assert.equal(frames.length,1)
  assert.deepEqual(manager.status().effect.calibration,warmVivid)
  assert.deepEqual(frames[0][3],[217,208,191])
  const wave={...run,effect:0,preset:-1}
  assert.equal((await panel.command(wave)).moving,true)
  await wait(260)
  assert.ok(frames.length>=3)
  assert.equal((await panel.command({...wave,playing:false})).moving,false)
  assert.equal(manager.status().playing,false)
  assert.equal((await panel.command(wave)).moving,true)
  manager.setPersistInTray(true)
  assert.equal(manager.status().persistInTray,true)
  assert.equal((await manager.stop()).ok,true)
})
test('invalid quick settings cannot start an out-of-range effect or brightness',()=>{
  for(const bad of [{effect:99},{preset:-2},{brightness:101},{playing:'true'}]){
    assert.throws(()=>desktopConfig({...request,...bad},device))
  }
})
