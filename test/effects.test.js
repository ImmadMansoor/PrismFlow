import {test} from 'node:test'
import assert from 'node:assert/strict'
import {effects,field,sequenceFrame,splitDuo,splitFlip,tapShift,colorRipple,tapPalette,sampleCompositeOmen,sampleCompositePoints} from '../public/engine.js'

test('slash travels across the board from either edge',()=>{
  for(const start of [.125,.875]){
    const hit=[{x:start,y:.5,t:0}]
    assert.ok(field(9,1-start,.5,.75/.95,hit)>.5)
    assert.ok(field(9,1-start,.5,0,hit)<.1)
  }
})

for(const count of [1,3,4,8,0]){
  test('effect range and motion on '+(count||'per-key')+' layout',()=>{
    const width=count||15
    for(const [i,[name]] of effects.entries()){
      const values=new Set()
      const center=(Math.floor(width/2)+.5)/width
      for(let frame=0;frame<120;frame++){
        const t=frame/24
        const sequence=sequenceFrame(i,t,count)
        for(let j=0;j<width;j++){
          const v=field(i,(j+.5)/width,.5,t,[{x:center,y:.5,t:0}],sequence)
          assert.ok(Number.isFinite(v)&&v>=0&&v<=1,name+' '+v)
          values.add(Math.round(v*255))
        }
      }
      if(i!==5&&i!==splitDuo)assert.ok(values.size>1,name+' never changed')
    }
  })
}
test('inward ripple peaks at the center after outward ripple',()=>{
  const hit=[{x:.5,y:.5,t:0}]
  const sample=(id,t)=>field(id,.5,.5,t,hit)
  assert.ok(sample(6,0)>sample(7,0))
  assert.ok(sample(7,.75)>sample(6,.75))
})

test('split duo, split flip, tap color shift, and color-cycle ripple render distinct multi-color patterns',()=>{
  const pal=Array.from({length:256},(_,n)=>[n,n,n])
  const redBlue={a:'#ff1e3c',b:'#1e7bff'}

  // Split duo: left half pure primary (red), right half pure secondary (blue) on OMEN 4-zone
  const duo=sampleCompositeOmen({effect:splitDuo,palette:pal,colors:redBlue,brightness:1},0,[])
  assert.deepEqual(duo[0],[255,30,60])
  assert.deepEqual(duo[1],[255,30,60])
  assert.deepEqual(duo[2],[30,123,255])
  assert.deepEqual(duo[3],[30,123,255])

  // Split flip: odd hitCount swaps left and right halves cleanly
  const flip0=sampleCompositeOmen({effect:splitFlip,palette:pal,colors:redBlue,hitCount:0,brightness:1},2,[])
  const flip1=sampleCompositeOmen({effect:splitFlip,palette:pal,colors:redBlue,hitCount:1,brightness:1},2,[])
  assert.deepEqual(flip0[0],[255,30,60])
  assert.deepEqual(flip0[3],[30,123,255])
  assert.deepEqual(flip1[0],[30,123,255])
  assert.deepEqual(flip1[3],[255,30,60])

  // Tap color shift: advances to a new vivid color on every keypress and holds it after the flash settles
  const shift0=sampleCompositeOmen({effect:tapShift,palette:pal,hitCount:0,brightness:1},5,[])
  const shift1=sampleCompositeOmen({effect:tapShift,palette:pal,hitCount:1,brightness:1},5,[])
  const shift2=sampleCompositeOmen({effect:tapShift,palette:pal,hitCount:2,brightness:1},5,[])
  assert.deepEqual(shift0[0],tapPalette[0])
  assert.deepEqual(shift1[0],tapPalette[1])
  assert.deepEqual(shift2[0],tapPalette[2])

  // Color-cycle ripple: consecutive presses emit distinct colors (and works as On typing overlay too)
  const cr1=sampleCompositeOmen({effect:colorRipple,palette:pal,brightness:1},1.0,[{slot:2,x:.54,y:.5,t:1.0,seq:1}])
  const cr2=sampleCompositeOmen({effect:colorRipple,palette:pal,brightness:1},3.0,[{slot:2,x:.54,y:.5,t:3.0,seq:2}])
  assert.notDeepEqual(cr1[2],cr2[2])
  assert.ok(cr1[2][0]>200&&cr2[2][2]>200,'press 1 is crimson-dominant and press 2 is blue-dominant')

  // Per-key Split duo renders crisp half red / half blue across points
  const perKey=sampleCompositePoints({effect:splitDuo,palette:pal,colors:redBlue,brightness:1},[[0.15,0.5],[0.85,0.5]],0,0,[])
  assert.deepEqual(perKey[0],[255,30,60])
  assert.deepEqual(perKey[1],[30,123,255])
})

test('Color shift overlay washes idle blue through all 8 hues, supports rapid typing & decay limits, and returns to idle',()=>{
  const deepBlue=[0,51,153]
  const bluePal=Array.from({length:256},()=>deepBlue)
  const makeCfg=(decay=1,effect=5)=>({
    effect,
    palette:effect===5?bluePal:Array.from({length:256},(_,n)=>[0,Math.round(n*0.5),n]),
    colors:{a:'#003399',b:'#00184d'},
    brightness:1,
    overlay:{enabled:true,effect:tapShift,color:[87,249,255],strength:1,decay,blend:'alpha'}
  })
  const pts=[[0.15,0.5],[0.5,0.5],[0.85,0.5]]

  // 1) Idle before any press -> exact deep blue on both OMEN and generic layouts
  const idleOmen=sampleCompositeOmen(makeCfg(),0,[])
  const idlePts=sampleCompositePoints(makeCfg(),pts,0,0,[])
  assert.ok(idleOmen.every(c=>c[0]===0&&c[1]===51&&c[2]===153))
  assert.ok(idlePts.every(c=>c[0]===0&&c[1]===51&&c[2]===153))

  // 2) Eight spaced presses + wraparound (#9 == #1), all distinct from idle #003399, returning to exact idle
  for(let seq=1;seq<=9;seq++){
    const hit=[{slot:2,x:0.54,y:0.5,t:seq*5,seq}]
    const expected=tapPalette[(seq-1)%tapPalette.length]
    assert.notDeepEqual(expected,deepBlue,'Every tapPalette hue must be distinct from idle #003399')
    const peakOmen=sampleCompositeOmen(makeCfg(1),seq*5+0.15,hit)
    const peakPts=sampleCompositePoints(makeCfg(1),pts,0,seq*5+0.15,hit)
    assert.deepEqual(peakOmen[0],expected)
    assert.deepEqual(peakOmen[3],expected)
    assert.deepEqual(peakPts[0],expected)
    assert.deepEqual(peakPts[2],expected)
    const settledOmen=sampleCompositeOmen(makeCfg(1),seq*5+1.6,hit)
    const settledPts=sampleCompositePoints(makeCfg(1),pts,0,seq*5+1.6,hit)
    assert.deepEqual(settledOmen[0],deepBlue)
    assert.deepEqual(settledPts[0],deepBlue)
  }

  // 3) Rapid typing mid-fade jumps straight to next hue at full peak without flashing back to blue
  const rapidHits=[
    {slot:0,x:0.19,y:0.4,t:1.0,seq:1},
    {slot:2,x:0.54,y:0.5,t:1.55,seq:2}
  ]
  const midFade=sampleCompositeOmen(makeCfg(1),1.54,rapidHits.slice(0,1))[0]
  assert.ok(midFade[0]>0&&midFade[2]>0,'first hit is mid-fade back toward blue before second press')
  const secondPeak=sampleCompositeOmen(makeCfg(1),1.56,rapidHits)[0]
  assert.deepEqual(secondPeak,tapPalette[1],'second rapid press immediately hits full tapPalette[1] without flashing blue')

  // 4) Decay limits: 2.0x holds >=130ms (>1 OMEN frame) and clears by 0.75s; 0.5x still active at 1.5s and clears by 3.0s
  const h0=[{slot:2,x:0.54,y:0.5,t:0,seq:1}]
  assert.deepEqual(sampleCompositeOmen(makeCfg(2.0),0.125,h0)[0],tapPalette[0],'2.0x decay holds peak for >120ms OMEN frame')
  assert.deepEqual(sampleCompositeOmen(makeCfg(2.0),0.75,h0)[0],deepBlue,'2.0x decay settles cleanly to idle blue')
  const slowMid=sampleCompositeOmen(makeCfg(0.5),1.5,h0)[0]
  assert.ok(slowMid[0]>20,'0.5x slow decay is still visibly fading at 1.5s')
  assert.deepEqual(sampleCompositeOmen(makeCfg(0.5),3.0,h0)[0],deepBlue,'0.5x decay settles cleanly to idle blue')

  // 5) Moving base (Tidal wave) keeps animating underneath while idle and after decay
  const moveA=sampleCompositeOmen(makeCfg(1,0),0.2,[])
  const moveB=sampleCompositeOmen(makeCfg(1,0),1.4,[])
  assert.notDeepEqual(moveA,moveB)

  // 6) Standalone Tap color shift base effect STILL holds its color indefinitely
  const holdBase=sampleCompositeOmen({effect:tapShift,palette:bluePal,hitCount:2,brightness:1},10,[])
  assert.deepEqual(holdBase[0],tapPalette[2])
})
