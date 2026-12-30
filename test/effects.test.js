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
