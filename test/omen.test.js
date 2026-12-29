import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeOmen,frame,matches} from '../omen.js'
import {omenZone,omenSampler,omenPoints,effects} from '../public/engine.js'

test('OMEN gaming block and surrounds match the physical report order',()=>{
  for(const label of 'QWERASDF')assert.equal(omenZone(label,.2),0)
  for(const label of '12345TGBZXCV')assert.equal(omenZone(label,.4),1)
  assert.equal(omenZone('J',.55),2)
  assert.equal(omenZone('Enter',.93),3)
  for(const [slot,[x,y]] of omenPoints.entries()){
    const f=omenSampler(6,0,[{x,y,t:0,slot}])
    assert.equal(f.indexOf(Math.max(...f)),slot)
  }
})
test('all effects produce four finite OMEN intensities',()=>{
  for(const id of effects.keys())for(let i=0;i<35;i++){
    const f=omenSampler(id,i/15,[{x:.23,y:.3,slot:0,t:0}])
    assert.equal(f.length,4)
    assert.ok(f.every(v=>v>=0&&v<=1))
  }
})

const profile={usagePage:89,usage:1,vendorId:1121,productId:3,path:'abc#HID_DEVICE_SYSTEM_VHF#test'}
const colors=[[1,2,3],[5,6,7],[9,10,11],[13,14,255]]
function fixture(count=4){
  const writes=[]
  class HID{
    getFeatureReport(){const a=Buffer.alloc(51);a[0]=1;a[1]=count;a[15]=1;return a}
    sendFeatureReport(bytes){writes.push(bytes);return bytes.length}
    close(){writes.push('closed')}
  }
  return {bridge:makeOmen({devices:()=>[profile],HID}),writes}
}
test('only the OMEN VHF profile is eligible',()=>{
  assert.ok(matches(profile))
  for(const change of [{productId:4},{usagePage:1},{path:'usb'},{vendorId:1}])
    assert.ok(!matches({...profile,...change}))
  const {bridge,writes}=fixture(8)
  assert.throws(()=>bridge.scan())
  assert.deepEqual(writes,['closed'])
})
test('OMEN scan makes no writes and frames require a current selection',()=>{
  const {bridge,writes}=fixture()
  const {id}=bridge.scan()
  assert.throws(()=>bridge.send({id:'stale',colors}))
  assert.throws(()=>bridge.send({id,colors:colors.slice(1)}))
  assert.deepEqual(writes,[])
  bridge.send({id,colors})
  bridge.send({id,colors})
  bridge.close()
  assert.deepEqual(writes.map(w=>w==='closed'?w:w[0]),[6,4,4,6,'closed'])
  assert.equal(writes[0][1],0)
  assert.equal(writes[3][1],1)
  assert.throws(()=>bridge.send({id,colors}))
})
test('four RGB zones in one complete HID report',()=>{
  const packet=frame(colors)
  assert.equal(packet.length,51)
  assert.deepEqual([...packet.slice(0,11)],[4,4,1,0,0,1,0,2,0,3,0])
  assert.deepEqual([...packet.slice(19,23)],[1,2,3,254])
  assert.equal(packet[33],254)
})
test('no further frames releases control',async()=>{
  const {bridge,writes}=fixture()
  bridge.send({id:bridge.scan().id,colors})
  await new Promise(resolve=>setTimeout(resolve,2100))
  assert.equal(writes.at(-1),'closed')
})
