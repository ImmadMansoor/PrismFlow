import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {omenStream,frame} from '../omen.js'

const colors=[[255,0,0],[33,45,88],[0,254,255],[80,90,100]]
function mock({zones=4,write=()=>51}={}){
  const packets=[]
  const port=omenStream({
    devicesAsync:async()=>[{vendorId:0x0461,productId:3,usagePage:0x59,usage:1,path:'a#HID_DEVICE_SYSTEM_VHF#b'}],
    HIDAsync:{open:async()=>({
      async getFeatureReport(){
        const info=Buffer.alloc(51)
        info[0]=1;info[1]=zones;info[15]=1
        return info
      },
      async sendFeatureReport(packet){packets.push(packet);return write(packet)},
      async close(){packets.push('closed')}
    })}
  })
  return {port,packets}
}

test('OMEN waits for a pending frame before fallback and release',async()=>{
  const pending=Promise.withResolvers(),started=Promise.withResolvers()
  const {port,packets}=mock({write:p=>{
    if(p[0]===4){started.resolve();return pending.promise}
    return 51
  }})
  await once(port,'message')
  port.postMessage({type:'frame',colors})
  await started.promise
  const released=once(port,'message')
  port.postMessage({type:'stop',fallbackColor:[1,2,3]})
  assert.equal(packets.length,2)
  pending.resolve(51)
  assert.deepEqual((await released)[0],{type:'released',ok:true,error:null,fallbackApplied:true})
  assert.deepEqual(packets.map(p=>p==='closed'?p:[p[0],p[1]]),[[6,0],[4,4],[4,4],[6,1],'closed'])
  assert.deepEqual(packets[1],frame(colors))
  assert.deepEqual(packets[2],frame(Array(4).fill([1,2,3])))
})

test('OMEN verifies the profile before control and releases after short writes',async()=>{
  const a=mock({zones:5})
  assert.match((await once(a.port,'error'))[0].message,/Unsupported/)
  assert.deepEqual(a.packets,['closed'])
  const b=mock({write:p=>p[0]===4?12:51})
  await once(b.port,'message')
  b.port.postMessage({type:'frame',colors})
  assert.match((await once(b.port,'error'))[0].message,/Incomplete/)
  assert.deepEqual([...b.packets.at(-2).slice(0,2)],[6,1])
  assert.equal(b.packets.at(-1),'closed')
})

test('OMEN acknowledges completed frames and reports a failed release',async()=>{
  const {port,packets}=mock({write:p=>p[0]===6&&p[1]===1?0:51})
  await once(port,'message')
  for(let i=0;i<2;i++){
    port.postMessage({type:'frame',colors})
    assert.equal((await once(port,'message'))[0].type,'ready')
  }
  port.postMessage({type:'stop'})
  const [result]=await once(port,'message')
  assert.equal(result.ok,false)
  assert.match(result.error,/Incomplete/)
  assert.equal(packets.length,5)
})

test('OMEN returns control if the stream stops refreshing',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {port,packets}=mock()
  await once(port,'message')
  for(let i=0;i<2;i++){
    port.postMessage({type:'frame',colors})
    await once(port,'message')
    t.mock.timers.tick(1200)
  }
  assert.equal(packets.length,3)
  const lost=once(port,'error')
  t.mock.timers.tick(800)
  assert.match((await lost)[0].message,/timed out/)
  assert.deepEqual([...packets.at(-2).slice(0,2)],[6,1])
  assert.equal(packets.at(-1),'closed')
})

test('OMEN still returns control if the requested fallback color fails',async()=>{
  let writes=0
  const {port,packets}=mock({write:()=>++writes===3?1:51})
  await once(port,'message')
  port.postMessage({type:'frame',colors})
  await once(port,'message')
  port.postMessage({type:'stop',fallbackColor:[3,2,1]})
  const [result]=await once(port,'message')
  assert.equal(result.ok,true)
  assert.equal(result.fallbackApplied,false)
  assert.match(result.error,/Incomplete/)
  assert.deepEqual([...packets.at(-2).slice(0,2)],[6,1])
})
