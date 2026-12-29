import {effects,field,zone,reactive,sequenceFrame} from './engine.js'
import {video,videoColor,importVideo} from './video.js'
const $=id=>document.getElementById(id)
const keys=[],codes=new Map()
const rows=[
  'Esc 1 2 3 4 5 6 7 8 9 0 - = Backspace:2',
  'Tab:1.5 Q W E R T Y U I O P [ ] \\:1.5',
  'Caps:1.8 A S D F G H J K L ; \' Enter:2.2',
  'Shift:2.3 Z X C V B N M , . / Shift:1.7 ↑ Del',
  'Ctrl:1.3 Win:1.3 Alt:1.3 Space:6.1 Alt Fn ← ↓ →'
]
const special={Esc:'Escape',Caps:'CapsLock',Win:'MetaLeft',Ctrl:'ControlLeft',Del:'Delete','↑':'ArrowUp','↓':'ArrowDown','←':'ArrowLeft','→':'ArrowRight'}
let t=0,last=0,painted=-100,sent=-100,hits=[],playing=true,id=0,palette,device,busy=false
function hit(x=.5,y=.5){
  hits.push({x,y,t})
  hits=hits.slice(-24)
  if(!playing) play(true)
}
rows.forEach((row,j)=>{
  const el=document.createElement('div')
  el.className='row'
  $('keyboard').append(el)
  let left=0
  for(const key of row.split(' ')){
    const [label,width='1']=key.split(':'),w=Number(width)
    const b=document.createElement('button')
    b.className='key';b.tabIndex=-1;b.textContent=label
    b.style.setProperty('--width',w)
    el.append(b)
    const x=(left+w/2)/15,y=(j+.5)/5
    left+=w
    keys.push({b,x,y})
    b.onclick=()=>{hit(x,y);b.blur()}
    codes.set((special[label]||label).toLowerCase(),[x,y])
    if(['Shift','Alt'].includes(label))codes.set(label+(x<.5?'Left':'Right'),[x,y])
  }
})
document.addEventListener('keydown',e=>{
  if(e.repeat||e.ctrlKey||e.metaKey||document.querySelector('dialog[open]')||e.target.matches('input,select')||(e.target.matches('button')&&[' ','Enter'].includes(e.key))||id===5||id===-1)return
  const xy=codes.get(e.code)||codes.get(e.key===' '?'space':e.key.toLowerCase())
  if(xy){e.preventDefault();hit(...xy)}
})
function settings(){
  $('rate').value=(+$('speed').value/100).toFixed(2)+'×'
  $('level').value=$('brightness').value+'%'
  video.playbackRate=+$('speed').value/100
  const a=$('first').value,b=$('second').value
  palette=chroma.scale(['#030411',b,a,chroma.mix(a,'white',.48)]).domain([0,.38,.83,1]).colors(256,'rgb')
  if(id===5)palette[255]=chroma(a).rgb()
}
function select(i,p){
  id=i;hits=[];t=0
  const [name,,a,b]=effects[i]||['Video loop',null,'#ffffff','#000000']
  $('title').textContent=name
  $('first').value=p?.a||a;$('second').value=p?.b||b
  $('speed').value=p?.speed??100;$('brightness').value=p?.brightness??85
  $('colors').style.visibility=i===-1?'hidden':'visible'
  $('second').disabled=i===5
  $('save').disabled=i===-1
  $('burst').disabled=i===5||i===-1
  $('hint').textContent=i===-1?'Local video · Looping sampled colors':i===5?'Static color · Adjust the first swatch':reactive(i)?'Type or click a key to trigger the effect':'Type or click a key to trigger a wave'
  Array.from($('effects').children).forEach((b,j)=>b.classList.toggle('active',i===j))
  $('import').classList.toggle('active',i===-1)
  if(p){$("group").value="all";filterEffects();$("effects").children[i].scrollIntoView({block:"nearest"})}
  settings()
  if(reactive(i))hit()
  if(i===-1)video.currentTime=0
  play(true)
}
effects.forEach(([name,icon,a,b],i)=>{
  const btn=document.createElement('button')
  btn.innerHTML='<b style="background:linear-gradient(140deg,'+a+'40,'+b+'33);color:'+a+'"><i data-lucide="'+icon+'"></i></b>'+name
  btn.onclick=()=>{select(i);btn.blur()}
  $('effects').append(btn)
})
function filterEffects(){
  const group=$('group').value
  $('effects').scrollTop=0
  for(const [i,b] of [...$('effects').children].entries()){
    const category=reactive(i)?'reactive':effects[i][4]?'sequence':'ambient'
    b.hidden=group!=='all'&&group!==category
  }
}
$('group').onchange=()=>{filterEffects();$('group').blur()}
function play(run){
  playing=run
  if(id===-1&&run)video.play().catch(()=>{});else video.pause()
  $('play').innerHTML='<i data-lucide="'+(run?'pause':'play')+'"></i>'
  $('play').setAttribute('aria-label',run?'Pause preview':'Play preview')
  $('mode').textContent=run?'Live preview':'Paused'
  lucide.createIcons()
}
for(const name of ['first','second','speed','brightness'])$(name).oninput=settings
$('reset').onclick=()=>select(id)
$('layout').onchange=()=>$('layout').blur()
$('play').onclick=()=>play(!playing)
$('burst').onclick=()=>hit()
$('import').onclick=()=>$('file').click()
$('file').onchange=e=>{
  const f=e.target.files[0];if(!f)return
  if(id===-1)select(0)
  importVideo(f,()=>select(-1));e.target.value=''
}
$('save').onclick=()=>{
  const preset={version:1,id,a:$('first').value,b:$('second').value,speed:+$('speed').value,brightness:+$('brightness').value}
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(preset)],{type:'application/json'}))
  link.download=effects[id][0]+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
$('load').onclick=()=>$('preset').click()
$('preset').onchange=async e=>{
  try{
    const f=e.target.files[0];if(!f)return
    if(f.size>4096)throw Error()
    const p=JSON.parse(await f.text())
    if(p.version!==1||!Number.isInteger(p.id)||!effects[p.id]||
      ![p.a,p.b].every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c))||
      !(Number.isFinite(p.speed)&&p.speed>=25&&p.speed<=200&&Number.isFinite(p.brightness)&&p.brightness>=0&&p.brightness<=100))throw Error()
    select(p.id,p)
  }catch{alert('Choose a valid PrismFlow JSON preset.')}
  e.target.value=''
}
async function api(path,data={}){
  const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  const value=await res.json()
  if(!res.ok)throw Error(value.error)
  return value
}
function output(d,msg){
  device=d
  $('status').textContent=d?'Stop streaming':'Connect keyboard'
  $('info').textContent=msg||(d?'Streaming to '+d.name+' · '+d.points.length+' LEDs':'Simulator only · Output stopped')
}
async function scan(){
  $('scan').disabled=true;$('list').replaceChildren()
  $('message').textContent='Checking local SDK server…'
  try{
    const devices=await api('scan')
    $('message').textContent=devices.length?'Choose a keyboard to start streaming. The layout selector affects only the simulator.':'OpenRGB reported no keyboards with controllable LEDs.'
    for(const d of devices){
      const b=document.createElement('button')
      b.textContent='Stream to '+d.name+' ('+d.points.length+' LEDs)'
      b.onclick=()=>{output(d);$('devices').close()}
      $('list').append(b)
    }
  }catch(e){$('message').textContent=e.message}
  finally{$('scan').disabled=false}
}
$('connect').onclick=()=>{
  if(device)return output(null)
  $('devices').showModal();scan()
}
$('scan').onclick=scan
document.addEventListener('visibilitychange',()=>{if(document.hidden&&device)output(null)})
function tick(now){
  requestAnimationFrame(tick)
  if(playing)t+=Math.min(100,now-last)*$('speed').value/100000
  last=now
  if(now-painted<30)return
  painted=now
  hits=hits.filter(h=>t-h.t<2)
  const n=+$('layout').value,lum=+$('brightness').value/100
  const frames=new Map()
  function color(x,y,count){
    if(!frames.has(count))frames.set(count,{
      sequence:sequenceFrame(id,t,count),
      mapped:count?hits.map(h=>({x:zone(h.x,count),y:.5,t:h.t})):hits
    })
    if(count){x=zone(x,count);y=.5}
    let rgb
    if(id===-1)rgb=videoColor(x,y,count?1/count:1/15)
    else {
      const {mapped,sequence}=frames.get(count)
      const val=field(id,x,y,t,mapped,sequence)
      rgb=palette[Math.round(val*255)]
    }
    return rgb.map(c=>Math.round(c*lum))
  }
  const cache=new Map()
  for(const {b,x,y} of keys){
    const z=n?zone(x,n):null
    if(!n||!cache.has(z))cache.set(z,'rgb('+color(x,y,n).join(',')+')')
    b.style.setProperty('--c',cache.get(z))
  }
  if(device&&!busy&&now-sent>=65){
    busy=true;sent=now
    const count=device.points.length
    const colors=device.points.map(([x,y])=>color(x,y,count<=8?count:0))
    api('frame',{id:device.id,colors}).catch(e=>output(null,e.message)).finally(()=>busy=false)
  }
}
select(0)
requestAnimationFrame(tick)
