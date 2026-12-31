import {createRequire} from 'node:module'
import {EventEmitter} from 'node:events'
import {randomUUID} from 'node:crypto'
import {omenPoints} from './public/engine.js'
const require=createRequire(import.meta.url)

// HID Lighting and Illumination page. Protocol references in NOTICES.md.
// This backend accepts only the tested HP VHF four-zone keyboard profile.
export function matches(d){
  return d.vendorId===0x0461&&d.productId===3&&d.usagePage===0x59&&d.usage===1&&
    d.path.toUpperCase().includes('#HID_DEVICE_SYSTEM_VHF#')
}
export function frame(colors){
  if(!Array.isArray(colors)||colors.length!==4||!colors.every(row=>Array.isArray(row)&&row.length===3&&
    row.every(v=>Number.isInteger(v)&&v>=0&&v<=255)))throw Error('Invalid OMEN frame')
  const report=Buffer.alloc(51)
  report.set([4,4,1])
  colors.forEach((rgb,i)=>{
    report.writeUInt16LE(i,3+i*2)
    report.set([...rgb.map(v=>Math.min(v,254)),254],19+i*4)
  })
  return report
}
function validateProfile(a){
  if(a.length!==51||a[0]!==1||a.readUInt16LE(1)!==4||a.readUInt32LE(15)!==1||
    a.readUInt32LE(19)>65000)throw Error('Unsupported OMEN lighting profile')
}
function controlPacket(auto){
  const report=Buffer.alloc(51)
  report.set([6,Number(auto)])
  return report
}
// Use node-hid's native async queue for the OMEN stream. Keep the same
// ready/released contract as the worker used by synchronous drivers.
export function omenStream(hid=require('node-hid')){
  const port=new EventEmitter()
  let handle,watchdog,stop,failure
  let busy=true,active=false,closing=false
  async function write(packet){
    if(await handle.sendFeatureReport(packet)!==51)throw Error('Incomplete OMEN lighting report')
  }
  async function release(){
    if(closing||busy)return
    closing=true
    clearTimeout(watchdog)
    let ok=true,error=null,fallbackApplied=false
    if(active){
      if(stop?.fallbackColor&&!failure){
        try{
          await write(frame(Array(4).fill(stop.fallbackColor)))
          fallbackApplied=true
        }catch(e){error=e.message}
      }
      try{await write(controlPacket(true))}catch(e){ok=false;error=e.message}
    }
    try{await handle?.close()}catch(e){ok=false;error=e.message}
    if(stop)port.emit('message',{type:'released',ok,error,fallbackApplied})
    else port.emit('error',failure)
  }
  function complete(err){
    busy=false
    if(err)failure=err
    if(stop||failure)return release()
    port.emit('message',{type:'ready'})
  }
  async function open(){
    const found=(await hid.devicesAsync(0x0461,3)).filter(matches)
    if(found.length!==1)throw Error('HP OMEN disconnected')
    handle=await hid.HIDAsync.open(found[0].path)
    validateProfile(Buffer.from(await handle.getFeatureReport(1,51)))
  }
  async function send(colors){
    const packet=frame(colors)
    if(!active){
      active=true
      await write(controlPacket(false))
      if(stop)return
    }
    await write(packet)
    clearTimeout(watchdog)
    watchdog=setTimeout(()=>{
      failure=Error('OMEN lighting stream timed out')
      release()
    },2000)
  }
  port.postMessage=msg=>{
    if(stop)return
    if(msg.type==='stop'){
      stop=msg
      // If a write is in flight, complete() will release immediately after it.
      release()
    }else if(!closing&&!busy){
      busy=true
      send(msg.colors).then(()=>complete(),complete)
    }
  }
  port.terminate=()=>port.postMessage({type:'stop'})
  open().then(()=>complete(),complete)
  return port
}
export function makeOmen(provider){
  let current,handle,watchdog,active=false
  function write(bytes){
    if(handle.sendFeatureReport([...bytes])!==51)throw Error('Incomplete OMEN lighting report')
  }
  function control(auto){
    write(controlPacket(auto))
  }
  function close(options={}){
    clearTimeout(watchdog)
    current=null
    if(!handle)return {released:true,fallbackApplied:false}
    let released=!active,fallbackApplied=false,error=null
    try{
      if(active){
        if(Array.isArray(options.fallbackColor)&&options.fallbackColor.length===3&&
          options.fallbackColor.every(v=>Number.isInteger(v)&&v>=0&&v<=255)){
          try{
            write(frame([options.fallbackColor,options.fallbackColor,options.fallbackColor,options.fallbackColor]))
            fallbackApplied=true
          }catch(e){error=e.message}
        }
        control(true)
        released=true
      }
    }catch(e){
      released=false
      error=e.message
    }finally{
      active=false
      const h=handle
      handle=null
      try{h.close()}catch(e){if(!error)error=e.message;released=false}
    }
    return {released,fallbackApplied,error}
  }
  function scan(){
    close()
    if(!provider&&process.platform!=='win32')return null
    const hid=provider||require('node-hid')
    const found=hid.devices(0x0461,3).filter(matches)
    if(found.length!==1)return null
    try{
      handle=new hid.HID(found[0].path)
      const a=Buffer.from(handle.getFeatureReport(1,51))
      validateProfile(a)
      current={id:randomUUID(),name:'HP OMEN · 4 zones',native:true,points:omenPoints}
      return current
    }catch(e){close();throw e}
  }
  function send({id,colors}){
    if(!current||id!==current.id)throw Error('Scan again to connect OMEN')
    const packet=frame(colors)
    try{
      if(!active){control(false);active=true}
      write(packet)
      clearTimeout(watchdog)
      watchdog=setTimeout(()=>{try{close()}catch(e){console.warn(e.message)}},2000)
    }catch(e){close();throw e}
  }
  return {scan,send,close,owns:id=>!!current&&current.id===id}
}
