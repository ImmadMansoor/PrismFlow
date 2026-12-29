import {test} from 'node:test'
import assert from 'node:assert/strict'
import {effects,field,sequenceFrame} from '../public/engine.js'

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
      if(i!==5)assert.ok(values.size>1,name+' never changed')
    }
  })
}
test('inward ripple peaks at the center after outward ripple',()=>{
  const hit=[{x:.5,y:.5,t:0}]
  const sample=(id,t)=>field(id,.5,.5,t,hit)
  assert.ok(sample(6,0)>sample(7,0))
  assert.ok(sample(7,.75)>sample(6,.75))
})
