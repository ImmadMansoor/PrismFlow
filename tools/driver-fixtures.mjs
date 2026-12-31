import {msiPerKeyPoints,msi3ZonePoints,msi4ZonePoints} from '../drivers/msi.js'
import {asusPerKeyPoints,asus4ZonePoints} from '../drivers/asus.js'
import {ite8291Points} from '../drivers/ite8291.js'
import {acerPh16Points,acer4ZonePoints} from '../drivers/acer.js'
import {alienware4ZonePoints} from '../drivers/alienware.js'
import {lenovoPoints} from '../drivers/lenovo.js'

const grid=n=>Array.from({length:n},(_,i)=>[(i%16+.5)/16,(Math.floor(i/16)+.5)/Math.ceil(n/16)])
export const models=[
  ['lenovo-4zone',lenovoPoints,33],
  ['lenovo-spectrum',grid(108),45,{keyCodes:Array.from({length:108},(_,i)=>i+1),extraKeyCodes:[502,503]}],
  ['acer-ene-4zone',acer4ZonePoints,33],
  ['acer-ph16-perkey',acerPh16Points,33],
  ['msi-mystic',msi4ZonePoints,50],
  ['msi-steelseries-3zone',msi3ZonePoints,33],
  ['msi-steelseries-perkey',msiPerKeyPoints,45],
  ['asus-aura',[[.5,.5]],33,{mode:'1zone'}],
  ['asus-aura',asus4ZonePoints,33,{mode:'4zone'}],
  ['asus-aura',asusPerKeyPoints,40,{mode:'perkey'}],
  ['alienware-v4',alienware4ZonePoints,40],
  ['alienware-v5',alienware4ZonePoints,40],
  ['ite8291-perkey',ite8291Points,33],
  ['razer-blade',[[.5,.5]],45],
  ['hid-lamparray',grid(256),33,{lampCount:256,maxChannel:254}]
].map(([driver,points,minInterval,meta={}])=>{
  const zoneCount=points.length<=8?points.length:0
  const name=driver+'-'+points.length
  return {driver,points,minInterval,meta,zoneCount,layout:String(zoneCount),name,path:'mock:'+name,id:name,native:true,live:true}
})
