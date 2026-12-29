import test from 'node:test'
import assert from 'node:assert/strict'
import {renderer} from '../playback.js'
import {effects,typingRipple} from '../public/engine.js'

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
