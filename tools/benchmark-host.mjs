// Host benchmark tool: measures cold start, daemon RSS/working set, and 2-layer render throughput.
import {spawn} from 'node:child_process'
import {performance} from 'node:perf_hooks'
import {sampleCompositeOmen,sampleCompositePoints,typingRipple,omenPoints} from '../public/engine.js'

const port=5174
const startMs=performance.now()

async function isUp(){
  try{
    const r=await fetch(`http://127.0.0.1:${port}/health`)
    return r.ok?await r.json():null
  }catch{return null}
}

let child=null
let health=await isUp()
let coldStartMs=0
if(!health){
  const t0=performance.now()
  child=spawn(process.execPath,['server.js'],{
    env:{...process.env,PRISMFLOW_APP:'1'},
    stdio:'ignore',
    windowsHide:true
  })
  while(performance.now()-t0<6000){
    health=await isUp()
    if(health){coldStartMs=performance.now()-t0;break}
    await new Promise(r=>setTimeout(r,25))
  }
}

if(!health)throw Error('Server did not become healthy')

const palette=Array.from({length:256},(_,i)=>[Math.round(52*i/255),Math.round(26*i/255),Math.round(120*i/255)])
const overlay={enabled:true,effect:typingRipple,color:[87,249,255],strength:0.9,decay:1,blend:'screen'}
const hits=[{slot:0,x:omenPoints[0][0],y:omenPoints[0][1],t:0.1},{slot:2,x:omenPoints[2][0],y:omenPoints[2][1],t:0.3}]

const tOmen=performance.now()
for(let i=0;i<5000;i++)sampleCompositeOmen({effect:5,palette,overlay,brightness:0.9},0.5+i*0.0001,hits)
const omenUs=((performance.now()-tOmen)*1000)/5000

const perKeyPts=Array.from({length:84},(_,i)=>[(i%14+0.5)/14,(Math.floor(i/14)+0.5)/6])
const tPerKey=performance.now()
for(let i=0;i<1000;i++)sampleCompositePoints({effect:5,palette,overlay,brightness:0.9},perKeyPts,0,0.5+i*0.0001,hits)
const perKeyUs=((performance.now()-tPerKey)*1000)/1000

let rssMb=null
try{
  const ps=spawn('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${health.pid}).WorkingSet64`],{windowsHide:true})
  let out=''
  for await(const chunk of ps.stdout)out+=chunk
  const bytes=Number(out.trim())
  if(Number.isFinite(bytes)&&bytes>0)rssMb=Math.round(bytes/1024/1024*10)/10
}catch{}

console.log(JSON.stringify({
  version:health.version,
  pid:health.pid,
  coldStartMs:Math.round(coldStartMs),
  daemonWorkingSetMb:rssMb,
  omen4ZoneRenderUs:Math.round(omenUs*10)/10,
  perKey84LedRenderUs:Math.round(perKeyUs*10)/10,
  totalBenchmarkMs:Math.round(performance.now()-startMs)
},null,2))

if(child){
  await fetch(`http://127.0.0.1:${port}/shutdown`,{
    method:'POST',
    headers:{'Content-Type':'application/json','x-prismflow-client':'native-tray'},
    body:'{"reason":"benchmark"}'
  }).catch(()=>{})
  setTimeout(()=>{try{child.kill()}catch{}},500).unref()
}
