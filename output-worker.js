import {parentPort} from 'node:worker_threads'
import {makeOmen} from './omen.js'

// One blocking driver operation at a time, away from the HTTP event loop.
const keyboard=makeOmen()
const device=keyboard.scan()
if(!device)throw Error('OMEN disconnected')

function releaseAndExit(fallbackColor){
  const result=keyboard.close({fallbackColor})
  parentPort.postMessage({
    type:'released',
    ok:result.released,
    fallbackApplied:result.fallbackApplied,
    error:result.error||null
  })
  parentPort.close()
}

parentPort.on('message',msg=>{
  if(msg===null||msg?.type==='stop'){
    releaseAndExit(msg?.fallbackColor)
    return
  }
  const colors=Array.isArray(msg)?msg:msg?.colors
  if(!colors)return
  try{
    keyboard.send({id:device.id,colors})
    parentPort.postMessage({type:'ready'})
  }catch(e){
    keyboard.close()
    throw e
  }
})

parentPort.postMessage({type:'ready'})
