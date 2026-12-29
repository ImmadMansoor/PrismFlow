import {makeOmen} from '../omen.js'
import {setTimeout as wait} from 'node:timers/promises'
const omen=makeOmen()
process.on('SIGINT',()=>{omen.close();process.exit()})
try{
  const device=omen.scan()
  if(!device)throw Error('No matching OMEN lighting device')
  console.log(device.name)
  for(let n=0;n<72;n++){
    const colors=device.points.map((_,i)=>{
      const glow=Math.max(0,1-Math.abs(i-(n%24)/6))
      return [5,Math.round(16+185*glow),Math.round(44+190*glow)]
    })
    omen.send({id:device.id,colors})
    await wait(90)
  }
  console.log('72 frames sent')
}finally{omen.close();console.log('Released')}
