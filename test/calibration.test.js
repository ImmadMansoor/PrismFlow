import test from 'node:test'
import assert from 'node:assert/strict'
import {applyOutputStage,normalizeCalibration,sampleCompositePoints} from '../public/engine.js'
import {balanceKey,warmVivid} from '../public/balance.js'
import {board,template,templates,validPaint,paintPixels} from '../public/board.js'
import {renderer} from '../playback.js'

const base={effect:5,time:0,playing:true,speed:1,brightness:.85,palette:Array(256).fill([125,80,50])}

test('calibration defaults to unchanged output for neutral or malformed settings',()=>{
  for(const profile of [null,{}, {gamma:1,gains:[100,100,100]}, {gamma:2,gains:[1,2]},
    {gamma:2,gains:[100,-1,20]}, {gamma:2,gains:[100,200,20]}, {gamma:Infinity,gains:[80,90,90]}]){
    assert.equal(normalizeCalibration(profile),null)
    const device=renderer()
    device.update({...base,calibration:profile},0)
    assert.deepEqual(device.colors(0)[0],[106,68,43])
  }
})

test('gamma preserves peak levels and neutrals, gains are bounded before brightness and order',()=>{
  const gamma={gamma:2,gains:[100,100,100]}
  assert.deepEqual(applyOutputStage([0,0,0],1,undefined,gamma),[0,0,0])
  assert.deepEqual(applyOutputStage([40,40,40],1,undefined,gamma),[40,40,40])
  assert.deepEqual(applyOutputStage([200,100,20],1,undefined,gamma),[200,50,2])
  assert.deepEqual(applyOutputStage([255,100,80],.5,[2,1,0],{gamma:1,gains:[125,50,0]}),[0,25,128])
})

test('White edge correction survives tray restore, raw zone checks bypass it',()=>{
  const device=renderer()
  const paint={layout:'omen',colors:template('omen',templates.find(t=>t.id==='snowGlow'))}
  device.update({...base,paint,calibration:warmVivid},0)
  const corrected=[[217,60,4],[217,1,7],[62,12,191],[217,208,191]]
  assert.deepEqual(device.colors(10),corrected)
  const state=device.snapshot(10)
  assert.deepEqual(state.calibration,warmVivid)
  assert.deepEqual(state.paint,paint)
  const check=[[200,0,0],[0,200,0],[0,0,200],[150,150,150]]
  device.setManual(check)
  assert.deepEqual(device.colors(12),check)
  device.update({...base,...state},20)
  assert.deepEqual(device.colors(20),corrected)
  device.update({...base,paint},30)
  assert.deepEqual(device.colors(30)[3],[217,217,217])
})

test('direct RGB output matches scaling then reordering for every channel order',()=>{
  const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
  const profiles=[null,warmVivid,{gamma:1.45,gains:[125,68,99]}]
  const samples=[[0,0,0],[255,255,255],[255,0,42],[82.25,123.5,217.75],[4,255,8],[1,0,0]]
  for(const calibration of profiles)for(const rgb of samples)for(const brightness of [0,.25,.85,1]){
    const peak=Math.max(...rgb)
    const scaled=rgb.map((c,i)=>{
      if(calibration&&peak>0){
        const adjusted=peak*(c/peak)**calibration.gamma
        c=Math.min(255,adjusted*calibration.gains[i]/100)
      }
      return Math.round(c*brightness)
    })
    for(const order of orders){
      assert.deepEqual(applyOutputStage(rgb,brightness,order,calibration),order.map(i=>scaled[i]))
    }
  }
})

test('all templates keep their targets and receive one calibration pass on each supported layout',()=>{
  assert.equal(new Set(templates.map(t=>t.id)).size,templates.length)
  for(const layout of ['omen','0','2','3','4','5','6','7','8']){
    const perKey=layout==='0'
    const points=perKey?board.map(k=>[k.x,k.y]):Array.from({length:+layout},(_,i)=>[(i+.5)/+layout,.5])
    const ids=perKey?board.map(k=>k.code):Array.from({length:layout==='omen'?4:+layout},(_,i)=>'z'+i)
    const device=layout==='omen'?renderer():renderer({native:false,points,keyMap:perKey?ids:undefined})
    const palettes=new Set()
    for(const style of templates){
      const paint={layout,colors:template(layout,style)}
      assert.ok(validPaint(paint))
      assert.deepEqual(new Set(Object.keys(paint.colors)),new Set(ids))
      assert.equal(paint.colors[ids.at(-1)],style.pad)
      const targets=paintPixels(paint,ids)
      palettes.add(JSON.stringify(targets))
      for(const calibration of [warmVivid,{gains:[83,108,92],gamma:1.45},null]){
        device.update({...base,paint,calibration},0)
        assert.deepEqual(device.colors(0),targets.map(rgb=>applyOutputStage(rgb,base.brightness,undefined,calibration)))
        assert.deepEqual(device.snapshot(0).paint,paint)
      }
    }
    assert.equal(palettes.size,templates.length)
  }
})

test('per-key correction applies once after audio, typing and paint',()=>{
  const cfg={...base,brightness:1,overlay:{enabled:true,effect:20,color:[240,128,64]},
    audio:{enabled:true,mode:'spectrum',color:[40,90,255]},paintRgb:[[255,25,57],null]}
  const args=[[[0,.5],[.5,.5]],0,0,[{x:.5,y:.5,t:0}],{bands:Array(8).fill(1)}]
  const raw=sampleCompositePoints(cfg,...args)
  const adjusted=sampleCompositePoints({...cfg,calibration:warmVivid},...args)
  assert.deepEqual(adjusted,raw.map(rgb=>applyOutputStage(rgb,1,undefined,warmVivid)))
})

test('calibration follows a keyboard model across scans and keeps different drivers separate',()=>{
  const d={name:'RGB',driver:'openrgb',layout:'4',points:Array(4)}
  assert.equal(balanceKey({...d,id:1}),balanceKey({...d,id:2}))
  assert.notEqual(balanceKey(d),balanceKey({...d,driver:'hp-omen'}))
})
