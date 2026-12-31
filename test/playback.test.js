import test from 'node:test'
import assert from 'node:assert/strict'
import {renderer} from '../playback.js'
import {effects,typingRipple,tapShift,splitFlip,tapPalette,sampleCompositePoints} from '../public/engine.js'

test('typing ripple waits, starts in the hit zone, spreads and fades',()=>{
  const p=renderer()
  p.update({...base,effect:typingRipple},0)
  const idle=p.colors(0)
  assert.ok(idle.every(c=>c[0]<5))
  assert.deepEqual(p.colors(2400),idle)
  p.hit(0,2400)
  for(let slot=0;slot<4;slot++){
    const sample=p.colors(2400+slot*255)
    assert.equal(sample[slot][0],255)
    if(slot<3)assert.ok(sample[slot+1][0]<5)
  }
  assert.deepEqual(p.colors(3900),idle)
  p.hit(2,4000)
  assert.equal(p.colors(4000)[2][0],255)
  const wave=p.colors(4300)
  assert.equal(wave[1][0],255)
  assert.equal(wave[3][0],255)
})

const base={effect:0,time:0,speed:1,playing:true,palette:Array.from({length:256},(_,n)=>[n,n,n])}
test('steady output wakes for typing, animations and audio and sleeps on pause',()=>{
  const p=renderer()
  p.update({...base,effect:5,overlay:{enabled:true,effect:typingRipple}},0)
  assert.equal(p.steady(),true)
  p.hit(1,100)
  p.colors(120)
  assert.equal(p.steady(),false)
  p.colors(5000)
  assert.equal(p.steady(),true)
  p.update({...base,effect:5,audio:{enabled:true}},5100)
  assert.equal(p.steady(),false)
  p.setPlaying(false,5200)
  assert.equal(p.steady(),true)
  p.update({...base,effect:typingRipple},5250)
  assert.equal(p.steady(),true)
  p.hit(0,5260)
  assert.equal(p.steady(),false)
  p.update(base,5300)
  assert.equal(p.steady(),false)
  p.update({...base,paint:{layout:'omen',colors:{z0:'#ff0000',z1:'#ffffff',z2:'#ff0000',z3:'#ffffff'}}},5400)
  assert.equal(p.steady(),true)
})

test('all built-in effects render independently of browser ticks',()=>{
  const p=renderer()
  for(const effect of effects.keys()){
    p.update({...base,effect},0)
    p.hit(2,0)
    for(const now of [0,125,350,1000,5000]){
      const colors=p.colors(now)
      assert.ok(colors.length===4&&colors.every(rgb=>rgb.length===3))
    }
  }
})
test('time advances while hidden and pause freezes the output',()=>{
  const p=renderer()
  p.update(base,0)
  assert.notDeepEqual(p.colors(0),p.colors(1450))
  p.update({...base,time:1.45,playing:false},1450)
  const frozen=p.colors(1450)
  p.hit(2,1550)
  assert.deepEqual(p.colors(9000),frozen)
})
test('pause holds audio levels and beat age until resume in both control paths',()=>{
  const p=renderer()
  const cfg={...base,effect:5,palette:base.palette.map(()=>[0,0,0]),
    audio:{enabled:true,mode:'spectrum',color:[255,0,0],sensitivity:1}}
  const levels={bands:Array(8).fill(.6),beatAt:100}
  p.update(cfg,0)
  p.setAudioState(levels)
  for(const tray of [true,false]){
    levels.bands=Array(8).fill(.6)
    if(tray)p.setPlaying(false,100)
    else p.update({...cfg,playing:false},100)
    const frozen=p.colors(100)
    assert.ok(frozen[0][0]>100)
    levels.bands=Array(8).fill(0)
    assert.deepEqual(p.colors(3000),frozen)
    p.setPlaying(true,3000)
    assert.deepEqual(p.colors(3000)[0],[0,0,0])
  }
})
test('manual RGB frames validate channels on non-OMEN devices',()=>{
  const p=renderer({native:false,points:[[.5,.5]]})
  for(const color of [[-1,0,0],[256,0,1],[0,0],[null,2,3]]){
    assert.throws(()=>p.setManual([color]),/Invalid LED frame/)
  }
  p.setManual([[4,8,16]])
  assert.deepEqual(p.colors(0),[[4,8,16]])
})
test('slow write cannot swallow initial center pulse or queue a replay',()=>{
  const p=renderer()
  p.update({...base,effect:6},0)
  const idle=p.colors(0)
  for(let ms=0;ms<200;ms++)p.hit(2,ms)
  const first=p.colors(1200)
  assert.equal(first[2][0],255)
  assert.ok(first[2][0]>first[0][0])
  assert.deepEqual(p.colors(3500),idle)
})
test('validate inputs and return to streaming after manual mode',()=>{
  const p=renderer()
  assert.throws(()=>p.update({...base,effect:45},0))
  assert.throws(()=>p.update({...base,palette:[]},0))
  assert.throws(()=>p.setManual([[1,2,3]]))
  const manual=Array.from({length:4},()=>[12,23,34])
  p.setManual(manual)
  assert.deepEqual(p.colors(800),manual)
  p.update(base,1000)
  assert.notDeepEqual(p.colors(1000),manual)
})

test('tap color shift and split flip persist state after hit decay and do not double-step on dedupe',()=>{
  const p=renderer()
  p.update({...base,effect:tapShift,colors:{a:'#ff1e3c',b:'#1e7bff'}},0)
  assert.deepEqual(p.colors(0)[0],tapPalette[0])

  // Helper pulse followed 20ms later by UI dedupe upgrade must advance hitCount only ONCE (color 1, not color 2!)
  p.hit(2,100,{source:'helper'})
  p.hit(0,120,{source:'ui',replaceRecentHelperMs:90})
  p.colors(120) // first hardware frame latches the hit
  assert.equal(p.snapshot(5000).hitCount,1)
  // 5 seconds later (long after hit decayed from hits[]), keyboard still holds tapPalette[1]!
  assert.deepEqual(p.colors(5000)[0],tapPalette[1])

  // Next distinct press advances to color 2
  p.hit(1,5500,{source:'ui'})
  p.colors(5500)
  assert.equal(p.snapshot(9000).hitCount,2)
  assert.deepEqual(p.colors(9000)[0],tapPalette[2])

  // Split flip swaps Red/Blue on every press and holds flipped state cleanly
  p.update({...base,effect:splitFlip,colors:{a:'#ff1e3c',b:'#1e7bff'},reset:true},10000)
  assert.deepEqual(p.colors(10000)[0],[255,30,60])
  assert.deepEqual(p.colors(10000)[3],[30,123,255])
  p.hit(2,10100,{source:'helper'})
  p.colors(10100)
  assert.deepEqual(p.colors(15000)[0],[30,123,255])
  assert.deepEqual(p.colors(15000)[3],[255,30,60])
})

test('cached per-key output matches the full pipeline across effects and calibration changes',()=>{
  const points=Array.from({length:120},(_,i)=>[(i%20+.5)/20,(Math.floor(i/20)+.5)/6])
  const player=renderer({native:false,points,keyMap:points.map((_,i)=>i?'KeyB':'KeyA')})
  const palette=base.palette.map(([v])=>[v,255-v,v>>1])
  const calibration={gains:[100,96,88],gamma:2.2}
  const paint={layout:'0',colors:{KeyA:'#e03947'}}
  for(const effect of effects.keys()){
    for(const extra of [{calibration,brightness:.71,order:[2,0,1]}, {brightness:.34},
      {calibration,overlay:{enabled:true,effect:typingRipple,color:[10,255,62]}}]){
      const cfg={...base,palette,effect,paint,...extra}
      player.update(cfg,0)
      for(const ms of [0,400,1360]){
        const expected=sampleCompositePoints({...cfg,paintRgb:[[224,57,71]]},points,0,ms/1000,[])
        assert.deepEqual(player.colors(ms),expected)
      }
    }
  }
})
