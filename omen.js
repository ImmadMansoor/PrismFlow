import {createRequire} from 'node:module'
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
export function makeOmen(provider){
  let current,handle,watchdog,active=false
  function write(bytes){
    if(handle.sendFeatureReport([...bytes])!==51)throw Error('Incomplete OMEN lighting report')
  }
  function control(auto){
    const report=Buffer.alloc(51)
    report.set([6,Number(auto)])
    write(report)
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
          write(frame([options.fallbackColor,options.fallbackColor,options.fallbackColor,options.fallbackColor]))
          fallbackApplied=true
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
      if(a.length!==51||a[0]!==1||a.readUInt16LE(1)!==4||a.readUInt32LE(15)!==1||
        a.readUInt32LE(19)>65000)throw Error('Unsupported OMEN lighting profile')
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
