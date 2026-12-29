import {parentPort, workerData} from 'node:worker_threads'
import {openNativeDriver} from './drivers/registry.js'

// One blocking HID driver operation at a time, away from the HTTP event loop.
const descriptor = workerData && workerData.driver ? workerData : {driver: 'hp-omen'}
const keyboard = openNativeDriver(descriptor)

function releaseAndExit(fallbackColor){
  const result = keyboard.close({fallbackColor})
  parentPort.postMessage({
    type: 'released',
    ok: Boolean(result.released),
    fallbackApplied: Boolean(result.fallbackApplied),
    error: result.error || null
  })
  parentPort.close()
}

parentPort.on('message', msg => {
  if(msg === null || msg?.type === 'stop'){
    releaseAndExit(msg?.fallbackColor)
    return
  }
  const colors = Array.isArray(msg) ? msg : msg?.colors
  if(!colors) return
  try{
    keyboard.send(colors)
    parentPort.postMessage({type: 'ready'})
  }catch(e){
    try{ keyboard.close() }catch{}
    throw e
  }
})

parentPort.postMessage({type: 'ready'})
