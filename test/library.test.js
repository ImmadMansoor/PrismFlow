import test from 'node:test'
import assert from 'node:assert/strict'
import {insideLoop,regionTargets,combineSelection} from '../public/selection.js'
import {solidSnapshot,readTemplates} from '../public/library.js'

const rects=['z1','z0','z1','z2','z3'].map((id,i)=>({id,left:i*10,right:i*10+9,top:0,bottom:9}))
test('lasso, box and brush select shared targets once, even across gaps and backwards drags',()=>{
  const loop=[{x:-1,y:-1},{x:30,y:0},{x:30,y:10},{x:0,y:11}]
  assert.equal(insideLoop(5,5,loop),true)
  assert.equal(insideLoop(36,5,loop),false)
  assert.deepEqual(regionTargets('lasso',rects,loop.reverse()),new Set(['z1','z0']))
  assert.deepEqual(regionTargets('box',rects,[{x:33,y:6},{x:12,y:2}]),new Set(['z0','z1','z2']))
  assert.deepEqual(regionTargets('brush',rects,[{x:2,y:5},{x:50,y:5}]),new Set(['z1','z0','z2','z3']))
})
test('subtraction changes only the selection and toggling a shared region affects it once',()=>{
  const all=new Set(['z0','z1','z2','z3'])
  const rest=combineSelection(all,['z0'],'subtract')
  assert.deepEqual([...rest],['z1','z2','z3'])
  assert.deepEqual(combineSelection(rest,['z0'],'add'),all)
  assert.deepEqual(combineSelection(all,['z0','z0'],'toggle'),rest)
  assert.deepEqual(combineSelection(rest,['z3'],'replace'),new Set(['z3']))
})
test('templates save the base and fixed colors before calibration and reject invalid libraries',()=>{
  const ids=new Set(['z0','z1','z2','z3'])
  const edits={z1:'#00FF00',z2:'#ffff00',z3:'#ffffff'}
  const colors=solidSnapshot(ids,edits,'#ff0000')
  edits.z2='#000000'
  assert.deepEqual(colors,{z0:'#ff0000',z1:'#00ff00',z2:'#ffff00',z3:'#ffffff'})
  const entries=[{name:'Citrus',colors}]
  assert.deepEqual(readTemplates(JSON.stringify(entries),'omen',ids),entries)
  assert.deepEqual(readTemplates(null,'omen',ids),[])
  for(const bad of ['{','{}','[null]',JSON.stringify([{name:'White edge',colors}]),
    JSON.stringify([{name:'X',colors:edits}]),JSON.stringify([{name:'Y',colors:{...colors,z0:'invalid'}}])]){
    assert.throws(()=>readTemplates(bad,'omen',ids))
  }
})
