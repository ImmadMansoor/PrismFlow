import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {nativeStream,openNativeDriver} from '../drivers/registry.js'
import {models} from '../tools/driver-fixtures.mjs'

function transport(log,hook=()=>{}){
  const op=(kind,bytes)=>{
    log.push([kind,...bytes])
    return hook(kind,bytes)??bytes.length
  }
  return {
    sendFeatureReport:p=>op('feature',p),
    write:p=>op('write',p),
    getFeatureReport(id,length){
      op('read',[id,length])
      const reply=Buffer.alloc(length)
      reply[0]=id
      reply[1]=0xca
      reply[4]=4
      return reply
    },
    close(){op('close',[])}
  }
}

function start(model,log,hook){
  const handle=transport(log,hook)
  let pending=false
  const asyncHandle=Object.fromEntries(Object.entries(handle).map(([name,fn])=>[name,async(...args)=>{
    assert.equal(pending,false,'overlapping HID operations')
    pending=true
    try{
      await new Promise(resolve=>setImmediate(resolve))
      return await fn(...args)
    }finally{pending=false}
  }]))
  return nativeStream(model,{HIDAsync:{open:async path=>{
    assert.equal(path,model.path)
    return asyncHandle
  }}})
}

for(const model of models){
  test(model.name+' streams identical ordered reports through async HID',async()=>{
    for(const fallbackColor of [undefined,[155,12,255]]){
      const expected=[],actual=[]
      const sync=openNativeDriver(model,{HID:class{constructor(){return transport(expected)}}})
      const port=start(model,actual)
      const next=async()=> (await once(port,'message'))[0]
      assert.equal((await next()).type,'ready')
      for(const t of [0,68,255]){
        const colors=model.points.map((_,i)=>[(t+i)%256,255-t,i%256])
        sync.send(colors)
        port.postMessage({type:'frame',colors})
        assert.equal((await next()).type,'ready')
        assert.deepEqual(actual,expected)
      }
      const result=sync.close({fallbackColor})
      port.postMessage({type:'stop',fallbackColor})
      const end=await next()
      assert.equal(end.type,'released')
      assert.equal(end.ok,true)
      assert.equal(end.fallbackApplied,result.fallbackApplied)
      assert.deepEqual(actual,expected)
    }
  })
}

test('stop during an Acer PH16 frame finishes all chunks before closing',async()=>{
  const events=[]
  const model=models.find(m=>m.driver==='acer-ph16-perkey')
  const port=start(model,events)
  await once(port,'message')
  port.postMessage({type:'frame',colors:model.points.map(()=>[11,22,33])})
  port.postMessage({type:'stop'})
  assert.equal((await once(port,'message'))[0].ok,true)
  assert.equal(events.filter(([op])=>op==='write').length,8)
  assert.deepEqual(events.at(-1),['close'])
})

test('partial MSI write closes the transport without acknowledging the frame',async()=>{
  const events=[]
  const model=models.find(m=>m.driver==='msi-steelseries-perkey')
  const port=start(model,events,k=>k==='write'?1:undefined)
  await once(port,'message')
  port.postMessage({type:'frame',colors:model.points.map(()=>[13,20,30])})
  const [error]=await once(port,'error')
  assert.match(error.message,/Incomplete/)
  assert.deepEqual(events.at(-1),['close'])
})

test('stop during open waits for the handle and sends no colors',async()=>{
  const pending=Promise.withResolvers()
  const events=[]
  const port=nativeStream(models[0],{HIDAsync:{open:()=>pending.promise}})
  port.postMessage({type:'stop',fallbackColor:[1,2,3]})
  pending.resolve(transport(events))
  const [result]=await once(port,'message')
  assert.equal(result.type,'released')
  assert.equal(result.ok,true)
  assert.deepEqual(events,[['close']])
})

test('failed open and failed close do not signal a successful session',async()=>{
  const failed=nativeStream(models[0],{HIDAsync:{open:async()=>{throw Error('unplugged')}}})
  assert.match((await once(failed,'error'))[0].message,/unplugged/)
  const port=start(models[0],[],op=>{if(op==='close')throw Error('device busy')})
  await once(port,'message')
  port.postMessage({type:'stop'})
  const [result]=await once(port,'message')
  assert.equal(result.ok,false)
  assert.equal(result.error,'device busy')
})

test('LampArray retries a rejected control report with padding and restores autonomy after a failed fallback',async()=>{
  const events=[]
  const model=models.find(m=>m.driver==='hid-lamparray')
  let fail=false
  const port=start(model,events,(k,p)=>{
    if(p[0]===6&&p.length<51)throw Error('needs padding')
    if(fail&&p[0]===4)throw Error('cannot send fallback')
  })
  await once(port,'message')
  port.postMessage({type:'frame',colors:model.points.map(()=>[45,57,12])})
  await once(port,'message')
  fail=true
  port.postMessage({type:'stop',fallbackColor:[44,55,66]})
  assert.deepEqual((await once(port,'message'))[0],{type:'released',ok:true,error:'cannot send fallback',fallbackApplied:false})
  assert.deepEqual(events.at(-2).slice(0,3),['feature',6,1])
  assert.equal(events.at(-2).length,52)
  assert.deepEqual(events.at(-1),['close'])
})
