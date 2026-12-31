// Compact Windows controller. Reuse the studio's palette, zone map and renderer.
import chroma from 'chroma-js'
import {board,template,templates,target,validPaint} from './public/board.js'
import {effects,normalizeCalibration,reactive} from './public/engine.js'
import {balanceKey} from './public/balance.js'
import {renderer} from './playback.js'
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises'
import {join} from 'node:path'

// Normalize the long Shift row into the same footprint as the other rows.
// Keep hardware coordinates unchanged for sampling and selection.
const keys=board.map(k=>{
  const span=k.pad?15:board.filter(other=>!other.pad&&other.row===k.row).reduce((n,key)=>n+key.width,0)
  const scale=15/span
  return {label:k.label,code:k.code,x:k.x*scale,y:k.y,width:k.width*scale,height:k.height||1}
})
const presets=templates.map(s=>({name:s.name,swatches:[s.left,s.gaming,s.middle,s.pad]}))

export function desktopConfig({effect,preset,brightness,playing,paint},device,profiles={}){
  const layout=device?.layout||'omen'
  if(!Number.isInteger(effect)||!effects[effect]||!Number.isInteger(brightness)||brightness<0||brightness>100||
    typeof playing!=='boolean'||!Number.isInteger(preset)||preset< -1||preset>=templates.length)throw Error('Invalid lighting selection')
  if(preset>=0){
    if(effect!==5)throw Error('Select Solid to use a template')
    paint={layout,colors:template(layout,templates[preset])}
  }
  if(paint&&(!validPaint(paint)||paint.layout!==layout))throw Error('Key colors do not match the keyboard')
  const [,,a,b]=effects[effect]
  const palette=chroma.scale(['#030411',b,a,chroma.mix(a,'white',.48)]).domain([0,.38,.83,1])
    .colors(256,'rgb').map(c=>chroma(c).rgb().map(Math.round))
  if(effect===5)palette[255]=chroma(a).rgb()
  const calibration=device?normalizeCalibration(profiles[balanceKey(device)]):null
  const order=device?.canCalibrate&&Array.isArray(profiles.order)&&profiles.order.every(Number.isInteger)&&
    profiles.order.slice().sort().join()==='0,1,2'?profiles.order:[0,1,2]
  return {effect,palette,brightness:brightness/100,playing,paint,colors:{a,b},order,calibration,speed:1,time:0}
}

export function desktopController(playback,folder){
  let devices=[],profiles={},preview,layout,indices,config,lastDevice
  const path=join(folder,'keyboard-colors.json')
  let saving=Promise.resolve()
  async function saveProfiles(input){
    const saved={}
    for(const [key,value] of Object.entries(input)){
      if(key.startsWith('prismflow.rgb.v1:')&&key.length<512&&normalizeCalibration(value))saved[key]=normalizeCalibration(value)
    }
    if(Array.isArray(input.order)&&input.order.length===3&&input.order.every(Number.isInteger)&&
      input.order.slice().sort().join()==='0,1,2')saved.order=input.order
    profiles=saved
    saving=saving.catch(()=>{}).then(async()=>{
      await mkdir(folder,{recursive:true})
      await writeFile(path+'.tmp',JSON.stringify(saved))
      await rename(path+'.tmp',path)
    })
    await saving
    return {}
  }
  function frame(){
    if(!preview)throw Error('Choose an effect first')
    const rgb=preview.colors(performance.now())
    return {moving:!preview.steady(),rgb:indices.map(i=>{
      const [r,g,b]=rgb[i]
      return r*65536+g*256+b
    })}
  }
  function update(c,nextLayout,reset){
    if(nextLayout!==layout){
      layout=nextLayout
      const perKey=layout==='0'
      const count=+layout||4
      const points=perKey?board.map(k=>[k.x,k.y]):Array.from({length:count},(_,i)=>[(i+.5)/count,.5])
      preview=layout==='omen'?renderer():renderer({native:false,points,zoneCount:+layout,keyMap:board.map(k=>k.code)})
      indices=board.map((k,i)=>perKey?i:Number(target(k,layout).slice(1)))
      reset=true
    }
    const now=performance.now()
    preview.update({...c,reset,calibration:null,order:[0,1,2],time:reset?0:preview.snapshot(now).time},now)
    config=c
  }
  async function command(p,scan){
    if(p.cmd==='catalog'){
      try{profiles=JSON.parse(await readFile(path,'utf8'))||{}}catch{}
      return {effects:effects.map(([name])=>name),presets,keys}
    }
    if(p.cmd==='scan'){
      devices=await scan()
      return devices.map(({id,name,layout})=>({id,name,layout}))
    }
    if(p.cmd==='frame')return frame()
    if(p.cmd==='hit'){
      const k=board[p.index]
      if(!k||!Number.isInteger(p.index)||!preview)throw Error('Invalid key')
      const h={x:k.x,y:k.y,slot:k.slot}
      preview.hit(h,performance.now())
      if(p.id)playback.desktopHit(p.id,h)
      return frame()
    }
    if(p.cmd!=='apply')throw Error('Unknown command')
    const d=p.id?devices.find(d=>d.id===p.id):null
    if(p.id&&!d)throw Error('Scan again to connect this keyboard')
    const next=desktopConfig(p,d,profiles)
    const reset=lastDevice!==d||config?.effect!==next.effect
    if(d)playback.desktopEffect(d.id,{...next,reset},p.connect===true)
    lastDevice=d
    update(next,d?.layout||'omen',reset)
    if(reset&&reactive(next.effect))preview.hit(1,performance.now())
    return {...frame(),calibrated:!!next.calibration,reactive:reactive(next.effect)}
  }
  return {command,saveProfiles}
}
