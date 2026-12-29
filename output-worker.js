import {parentPort} from 'node:worker_threads'
import {makeOmen} from './omen.js'

// One blocking driver operation at a time, away from the HTTP event loop.
const keyboard=makeOmen()
const device=keyboard.scan()
if(!device)throw Error('OMEN disconnected')
parentPort.on('message',colors=>{
  if(colors===null){
    keyboard.close()
    parentPort.close()
    return
  }
  try{
    keyboard.send({id:device.id,colors})
    parentPort.postMessage('ready')
  }catch(e){keyboard.close();throw e}
})
parentPort.postMessage('ready')
