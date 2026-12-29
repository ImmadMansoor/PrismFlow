import {Client} from 'openrgb-sdk'
import {randomUUID} from 'node:crypto'

// Use reported LED coordinates when available. A linear device is a strip.
export function layout(device) {
  const n = device.leds.length
  const points = Array.from({length:n}, (_,i)=>[(i+.5)/n,.5])
  let offset=0
  for(const zone of device.zones){
    const m=zone.matrix
    m?.keys.forEach((row,y)=>row.forEach((id,x)=>{
      if(Number.isInteger(id) && id>=0 && id<zone.ledsCount && offset+id<n)
        points[offset+id]=[(x+.5)/m.width,(y+.5)/m.height]
    }))
    offset+=zone.ledsCount
  }
  return points
}

export function makeBridge(create=()=>new Client('PrismFlow',6742,'127.0.0.1')){
  let client, devices=[], active
  function close(){
    const old=client
    client=null
    devices=[]
    active=null
    old?.disconnect()
  }
  async function scan(){
    close()
    const sdk=client=create()
    const invalidate=()=>{ if(client===sdk) close() }
    for(const event of ['error','disconnect','deviceListUpdated']) sdk.on(event,invalidate)
    let timeout
    try{
      const found=await Promise.race([
        sdk.connect().then(()=>sdk.getAllControllerData()),
        new Promise((_,reject)=>{ timeout=setTimeout(()=>reject(Error('Timeout')),4000) })
      ])
      if(client!==sdk) throw Error('Disconnected')
      devices=found.filter(d=>d.type===5 && d.leds.length && d.leds.length<=2048)
        .map(d=>({id:randomUUID(),index:d.deviceId,name:d.name,points:layout(d)}))
      return devices.map(({index,...info})=>info)
    }catch{
      invalidate()
      throw Error('OpenRGB unavailable. Start its SDK server on localhost port 6742 and scan again.')
    }finally{ clearTimeout(timeout) }
  }
  function send({id,colors}){
    const d=devices.find(d=>d.id===id)
    if(!d || !client?.isConnected) throw Error('Keyboard disconnected. Scan again.')
    if(!Array.isArray(colors)||colors.length!==d.points.length||
      !colors.every(c=>Array.isArray(c)&&c.length===3&&c.every(v=>Number.isInteger(v)&&v>=0&&v<=255)))
      throw Error('Invalid LED frame')
    if(active!==id) client.setCustomMode(d.index)
    active=id
    client.updateLeds(d.index,colors.map(([red,green,blue])=>({red,green,blue})))
  }
  function owns(id){
    return Boolean(client?.isConnected&&devices.some(d=>d.id===id))
  }
  function info(id){
    const d=devices.find(item=>item.id===id)
    if(!d)throw Error('Keyboard disconnected. Scan again.')
    return {id:d.id,name:d.name,points:d.points}
  }
  return {scan,send,close,owns,info}
}
