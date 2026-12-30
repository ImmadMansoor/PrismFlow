import {effects,field,zone,reactive,sequenceFrame,omenZone,omenPoints,omenSampler,typingRipple,tapShift,splitDuo,splitFlip,colorRipple,tapPalette,overlayEffectIds,blendModes,audioModes,sampleCompositeOmen,sampleCompositePoints} from './engine.js'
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
let t=0,last=0,painted=-100,sent=-100,hits=[],hitSeq=0,pendingHits=0,previewWave=null,playing=true,id=0,palette,device,busy=false
const fixedCycleEffects=new Set([tapShift,colorRipple])
const paletteReactive=i=>i===1||(i>=6&&i<=13)||i===typingRipple
const cycleDots=[]
for(const rgb of tapPalette){
  const dot=document.createElement('span')
  dot.className='cycle-dot'
  dot.style.setProperty('--dot','rgb('+rgb.join(',')+')')
  $('cycleStrip').append(dot)
  cycleDots.push(dot)
  const mini=document.createElement('i')
  mini.style.setProperty('--dot','rgb('+rgb.join(',')+')')
  $('overlayCycleBadge').append(mini)
}
const badgeLabel=document.createElement('span')
badgeLabel.textContent='8-color cycle'
$('overlayCycleBadge').append(badgeLabel)
function updateCycleHighlight(){
  const active=id===colorRipple
    ?((Math.max(0,hitSeq-1))%tapPalette.length)
    :((hitSeq%tapPalette.length)+tapPalette.length)%tapPalette.length
  for(let i=0;i<cycleDots.length;i++){
    cycleDots[i].classList.toggle('active',i===active)
  }
}
function hit(x=.5,y=.5,slot){
  if(checking||$('calibration').open||id<0)return
  if(!playing) play(true)
  if(device?.live){
    // Sync any pre-press state (like resume from pause or slider changes) BEFORE incrementing hitSeq!
    syncLive()
  }
  hitSeq++
  hits.push({x,y,t,slot,seq:hitSeq})
  hits=hits.slice(-24)
  updateCycleHighlight()
  if(device?.live){
    pendingHits++
    post({type:'hit',x,y,slot:slot??omenZone('',x)})
  }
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
    const slot=omenZone(label,x)
    keys.push({b,x,y,slot})
    b.onclick=()=>{hit(x,y,slot);b.blur()}
    codes.set((special[label]||label).toLowerCase(),[x,y,slot])
    if(['Shift','Alt'].includes(label))codes.set(label+(x<.5?'Left':'Right'),[x,y,slot])
  }
})
document.addEventListener('keydown',e=>{
  if(e.repeat||e.ctrlKey||e.metaKey||document.querySelector('dialog[open]')||e.target.matches('input,select')||(e.target.matches('button')&&[' ','Enter'].includes(e.key))||((id===5||id===splitDuo)&&!$('overlayOn').checked)||id===-1)return
  const physical=e.code.replace(/^(Key|Digit)/,'').toLowerCase()
  const xy=/^Numpad/.test(e.code)?[.95,.5,3]:codes.get(e.code)||codes.get(physical)||codes.get(e.key===' '?'space':e.key.toLowerCase())
  if(xy){e.preventDefault();hit(...xy)}
})
function currentOverlay(){
  if(id<0||!$('overlayOn').checked)return null
  return {
    enabled:true,
    effect:+$('overlayEffect').value,
    color:chroma($('overlayColor').value).rgb().map(Math.round),
    strength:+$('overlayStrength').value/100,
    decay:+$('overlayDecay').value/100,
    blend:$('overlayBlend').value
  }
}
function currentAudio(){
  if(id<0||!$('audioOn').checked)return null
  return {
    enabled:true,
    mode:$('audioMode').value,
    color:chroma($('audioColor').value).rgb().map(Math.round),
    sensitivity:+$('audioSens').value/100,
    blend:$('audioBlend').value
  }
}
let audioTelemetry={level:0,bass:0,mid:0,high:0,bands:[0,0,0,0,0,0,0,0],beatCount:0,beatAt:-1}
let previewAudioWs=null
function syncAudioSubscription(){
  const want=id>=0&&$('audioOn').checked
  if(device?.live&&socket?.readyState===WebSocket.OPEN){
    post({type:'audio-sub',enabled:want})
    if(previewAudioWs){try{previewAudioWs.close()}catch{};previewAudioWs=null}
    return
  }
  if(!want){
    if(previewAudioWs){try{previewAudioWs.close()}catch{};previewAudioWs=null}
    audioTelemetry={level:0,bass:0,mid:0,high:0,bands:[0,0,0,0,0,0,0,0],beatCount:0,beatAt:-1}
    $('audioMeterFill').style.width='0%'
    $('audioBar').classList.remove('beat')
    $('audioStatus').textContent='WASAPI loopback · System output only (no mic)'
    return
  }
  if(previewAudioWs&&previewAudioWs.readyState<2)return
  const ws=previewAudioWs=new WebSocket('ws://'+location.host+'/live')
  ws.onopen=()=>{
    if(previewAudioWs!==ws)return ws.close()
    ws.send(JSON.stringify({type:'audio-sub',enabled:true}))
  }
  ws.onmessage=({data})=>{
    if(previewAudioWs!==ws)return
    try{handleAudioMessage(JSON.parse(data))}catch{}
  }
  ws.onclose=()=>{if(previewAudioWs===ws)previewAudioWs=null}
}
function handleAudioMessage(msg){
  if(msg.type==='audio'){
    const now=performance.now()
    audioTelemetry.level=msg.level
    audioTelemetry.bass=msg.bass
    audioTelemetry.mid=msg.mid
    audioTelemetry.high=msg.high
    audioTelemetry.bands=msg.bands
    audioTelemetry.beatCount=msg.beatCount||0
    if(msg.beat)audioTelemetry.beatAt=now
    $('audioMeterFill').style.width=Math.round(Math.min(1,msg.level*1.25)*100)+'%'
    $('audioBar').classList.toggle('beat',audioTelemetry.beatAt>=0&&(now-audioTelemetry.beatAt)<150)
  }else if(msg.type==='audio-status'){
    if(msg.status==='on')$('audioStatus').textContent='Live · Listening to Windows playback (WASAPI loopback)'
    else if(msg.status==='starting')$('audioStatus').textContent='Starting WASAPI loopback audio…'
    else if(msg.status==='error')$('audioStatus').textContent='Audio capture unavailable on this device.'
    else $('audioStatus').textContent='WASAPI loopback · System output only (no mic)'
  }
}
function liveAudioState(now){
  if(!$('audioOn').checked)return null
  return {
    level:audioTelemetry.level,
    bass:audioTelemetry.bass,
    mid:audioTelemetry.mid,
    high:audioTelemetry.high,
    bands:audioTelemetry.bands,
    beatCount:audioTelemetry.beatCount,
    beatAge:audioTelemetry.beatAt>=0?(now-audioTelemetry.beatAt)/1000:99,
    beatPulse:audioTelemetry.beatAt>=0?Math.max(0,Math.exp(-(now-audioTelemetry.beatAt)/240)):0
  }
}
function settings(){
  $('rate').value=(+$('speed').value/100).toFixed(2)+'×'
  $('level').value=$('brightness').value+'%'
  $('overlayLevel').value=$('overlayStrength').value+'%'
  $('overlayDecayVal').value=(+$('overlayDecay').value/100).toFixed(2)+'×'
  $('hexO').textContent=$('overlayColor').value.toUpperCase()
  $('overlayBar').classList.toggle('inactive',!$('overlayOn').checked)
  $('overlayBar').hidden=id===-1
  const overlayUsesCycle=fixedCycleEffects.has(+$('overlayEffect').value)
  $('overlaySwatch').hidden=overlayUsesCycle
  $('overlayCycleBadge').hidden=!overlayUsesCycle
  const baseUsesCycle=fixedCycleEffects.has(id)
  const waveOverridden=paletteReactive(id)&&$('overlayOn').checked
  $('swatches').hidden=baseUsesCycle
  $('cycleStrip').hidden=!baseUsesCycle
  $('colorsCaption').textContent=baseUsesCycle?'Cycle palette (8 colors)':'Colors'
  $('first').disabled=baseUsesCycle||waveOverridden
  $('second').disabled=id===5||baseUsesCycle
  $('swap').disabled=id===5||baseUsesCycle||waveOverridden
  $('colorsNote').hidden=!waveOverridden
  $('colorsNote').textContent=waveOverridden
    ?(overlayUsesCycle
      ?'On typing controls the wave using the 8-color cycle below, or turn it off to use Wave.'
      :'On typing controls the wave. Edit its color below or turn it off to use Wave.')
    :''
  updateCycleHighlight()
  $('audioSensVal').value=(+$('audioSens').value/100).toFixed(2)+'×'
  $('hexAu').textContent=$('audioColor').value.toUpperCase()
  $('audioBar').classList.toggle('inactive',!$('audioOn').checked)
  $('audioBar').hidden=id===-1
  $('burst').disabled=checking||(id===5&&!$('overlayOn').checked)||(id===splitDuo&&!$('overlayOn').checked)||id===-1
  video.playbackRate=+$('speed').value/100
  const a=$('first').value,b=$('second').value
  $('hexA').textContent=a.toUpperCase()
  $('hexB').textContent=b.toUpperCase()
  const [lblA,lblB]=id===5?[$('overlayOn').checked?'Idle color':'Color','Unused']
    :(id===splitDuo||id===splitFlip)?['Left half','Right half']
    :paletteReactive(id)?['Wave','Base glow']
    :['Primary','Secondary']
  $('labelA').textContent=lblA
  $('labelB').textContent=lblB
  $('first').setAttribute('aria-label',lblA+' color')
  $('second').setAttribute('aria-label',lblB+' color')
  document.body.style.setProperty('--a',a)
  for(const key of ['speed','brightness','overlayStrength','overlayDecay','audioSens']){
    const slider=$(key)
    slider.style.setProperty('--fill',100*(slider.value-slider.min)/(slider.max-slider.min)+'%')
  }
  nextDraw=0
  const floor=paletteReactive(id)&&b.toLowerCase()==='#000000'?'#000000':'#030411'
  palette=chroma.scale([floor,b,a,chroma.mix(a,'white',.48)]).domain([0,.38,.83,1]).colors(256,'rgb')
  if(id===5)palette[255]=chroma(a).rgb()
  updateScopeUi()
}
function applyOverlayControls(ov){
  $('overlayOn').checked=Boolean(ov?.enabled)
  $('overlayColor').value=ov?.color||'#57f9ff'
  $('overlayStrength').value=ov?.strength??85
  $('overlayEffect').value=String(ov?.effect??typingRipple)
  $('overlayBlend').value=ov?.blend||'screen'
  $('overlayDecay').value=ov?.decay??100
}
function applyAudioControls(au,skipSub=false){
  $('audioOn').checked=Boolean(au?.enabled)
  $('audioColor').value=au?.color||'#ff2458'
  $('audioSens').value=au?.sensitivity??120
  $('audioMode').value=au?.mode||'beat-pulse'
  $('audioBlend').value=au?.blend||'screen'
  if(!skipSub)syncAudioSubscription()
}
function select(i,p,opts={}){
  liveReset=!opts.preserveLive
  if(checking)checkZones(false)
  id=i;hits=[];hitSeq=Number.isInteger(opts.hitCount)&&opts.hitCount>=0?opts.hitCount:0;pendingHits=0;previewWave=null;t=opts.time??0
  const [name,,a,b]=effects[i]||['Video loop',null,'#ffffff','#000000']
  $('title').textContent=name
  $('first').value=p?.a||a;$('second').value=p?.b||b
  $('speed').value=p?.speed??100;$('brightness').value=p?.brightness??85
  applyOverlayControls(p?.overlay)
  applyAudioControls(p?.audio,Boolean(opts.skipAudioSub))
  $('colors').style.visibility=i===-1?'hidden':'visible'
  $('second').disabled=i===5
  $('swap').disabled=i===5
  $('save').disabled=i===-1
  $('hint').textContent=i===-1?'Local video · Looping sampled colors'
    :i===5&&!$('overlayOn').checked?'Static color · Adjust the color swatch or enable On typing'
    :i===1?'Type or click a key for a wave · Set Base glow to black for dark keys between waves.'
    :i===splitDuo?'Half & half split · Pick any two colors or click Swap'
    :i===splitFlip?'Half & half split · Type or click a key to flip the colors'
    :i===tapShift?'Type or click a key to shift the keyboard to a new color'
    :i===colorRipple?'Every keypress fires a ripple in a new color'
    :reactive(i)||$('overlayOn').checked?'Type or click a key to trigger the reactive crest'
    :'Type or click a key to trigger a wave'
  Array.from($('effects').children).forEach((b,j)=>{
    b.classList.toggle('active',i===j)
    b.setAttribute('aria-pressed',String(i===j))
  })
  $('import').classList.toggle('active',i===-1)
  if(p&&!opts.skipScroll){clearFilters();$("effects").children[i].scrollIntoView({block:"nearest"})}
  settings()
  if(i===typingRipple)$('hint').textContent='Type to light a zone. Stop typing and it fades.'
  else if(!opts.silent&&i!==tapShift&&i!==splitFlip&&i!==colorRipple&&(reactive(i)||($('overlayOn').checked&&!fixedCycleEffects.has(+$('overlayEffect').value))))hit()
  if(i===-1)video.currentTime=0
  play(opts.playing!==false)
  if(!opts.skipActivitySync)syncTypingActivity()
}
const thumbnails=[]
const visible=new Set()
const observe=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(isIntersecting)visible.add(target)
    else visible.delete(target)
  }
},{root:$('effects')})
effects.forEach(([name,,a,b],i)=>{
  const btn=document.createElement('button')
  const canvas=document.createElement('canvas')
  canvas.width=120;canvas.height=80
  canvas.setAttribute('aria-hidden','true')
  thumbnails.push({canvas,ctx:canvas.getContext('2d'),colors:chroma.scale(['#0a0b18',b,a]).colors(64)})
  btn.append(canvas,document.createTextNode(name))
  if(i===typingRipple||i===tapShift||i===splitDuo||i===splitFlip||i===colorRipple)btn.style.order='-1'
  btn.onclick=()=>{select(i);btn.blur()}
  $('effects').append(btn)
  observe.observe(canvas)
})
function filterEffects(){
  const group=$('group').value
  const query=$('search').value.trim().toLowerCase()
  $('effects').scrollTop=0
  for(const [i,b] of [...$('effects').children].entries()){
    const category=reactive(i)?'reactive':effects[i][4]?'sequence':'ambient'
    b.hidden=(group!=='all'&&group!==category)||!b.textContent.toLowerCase().includes(query)
  }
  $('empty').hidden=!!$('effects').querySelector('button:not([hidden])')
}
function clearFilters(){
  $('group').value='all';$('search').value='';filterEffects()
}
$('clearSearch').onclick=clearFilters
$('search').oninput=filterEffects
$('swap').onclick=()=>{
  const a=$('first').value
  $('first').value=$('second').value
  $('second').value=a
  settings()
}
function expand(){
  const full=document.body.classList.toggle('focus')
  for(const el of document.querySelectorAll('header,aside,.config,footer'))el.inert=full
  const btn=$('expand')
  btn.title=full?'Exit expanded preview':'Expand preview'
  btn.setAttribute('aria-label',btn.title)
  btn.innerHTML='<i data-lucide="'+(full?'minimize':'maximize')+'"></i>'
  lucide.createIcons()
  btn.focus({preventScroll:true})
  nextDraw=0
}
$('expand').onclick=expand
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&document.body.classList.contains('focus'))expand()
})
$('group').onchange=()=>{filterEffects();$('group').blur()}
function play(run){
  playing=run
  document.body.classList.toggle('paused',!run)
  if(id===-1&&run)video.play().catch(()=>{});else video.pause()
  $('play').innerHTML='<i data-lucide="'+(run?'pause':'play')+'"></i>'
  $('play').setAttribute('aria-label',run?'Pause preview':'Play preview')
  $('mode').textContent=run?'Live preview':'Paused'
  lucide.createIcons()
}
for(const name of ['first','second','speed','brightness','overlayColor','overlayStrength','overlayDecay','audioColor','audioSens'])$(name).oninput=settings
for(const name of ['first','second'])$(name).onchange=()=>{
  if(paletteReactive(id)&&!$('overlayOn').checked&&!checking&&!$('calibration').open){
    previewWave={x:.5,y:.5,slot:2,startMs:performance.now()}
  }
}
for(const name of ['overlayOn','overlayEffect','overlayBlend'])$(name).onchange=()=>{
  if(name==='overlayOn'||name==='overlayEffect')previewWave=null
  settings()
  if(name==='overlayOn'){
    if($('overlayOn').checked&&![tapShift,splitFlip,colorRipple].includes(id)&&!fixedCycleEffects.has(+$('overlayEffect').value))hit()
    syncTypingActivity()
  }
  $(name).blur()
}
for(const name of ['audioOn','audioMode','audioBlend'])$(name).onchange=()=>{
  settings()
  syncAudioSubscription()
  $(name).blur()
}
$('blueShift').onclick=()=>{
  select(5,{
    a:'#003399',b:'#00184d',speed:100,brightness:90,
    overlay:{enabled:true,effect:tapShift,color:'#57f9ff',strength:100,blend:'alpha',decay:100}
  })
  $('blueShift').blur()
}
$('musicDrop').onclick=()=>{
  select(0,{
    a:'#0d3b66',b:'#081126',speed:85,brightness:95,
    audio:{enabled:true,mode:'color-drop',color:'#ff2458',sensitivity:135,blend:'screen'}
  })
  $('musicDrop').blur()
}
$('violetIce').onclick=()=>{
  select(5,{
    a:'#341a78',b:'#1a0f3d',speed:100,brightness:90,
    overlay:{enabled:true,effect:typingRipple,color:'#57f9ff',strength:90,blend:'screen',decay:100}
  })
  $('violetIce').blur()
}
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
  const hasOverlay=$('overlayOn').checked
  const hasAudio=$('audioOn').checked
  const preset={
    version:hasAudio?3:hasOverlay?2:1,
    id,a:$('first').value,b:$('second').value,
    speed:+$('speed').value,brightness:+$('brightness').value
  }
  if(hasOverlay){
    preset.overlay={
      enabled:true,
      effect:+$('overlayEffect').value,
      color:$('overlayColor').value,
      strength:+$('overlayStrength').value,
      blend:$('overlayBlend').value,
      decay:+$('overlayDecay').value
    }
  }
  if(hasAudio){
    preset.audio={
      enabled:true,
      mode:$('audioMode').value,
      color:$('audioColor').value,
      sensitivity:+$('audioSens').value,
      blend:$('audioBlend').value
    }
  }
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(preset,null,2)],{type:'application/json'}))
  link.download=effects[id][0]+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
$('load').onclick=()=>$('preset').click()
$('preset').onchange=async e=>{
  try{
    const f=e.target.files[0];if(!f)return
    if(f.size>8192)throw Error()
    const p=JSON.parse(await f.text())
    if(![1,2,3].includes(p.version)||!Number.isInteger(p.id)||!effects[p.id]||
      ![p.a,p.b].every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c))||
      !(Number.isFinite(p.speed)&&p.speed>=25&&p.speed<=200&&Number.isFinite(p.brightness)&&p.brightness>=0&&p.brightness<=100))throw Error()
    if(p.version>=2&&p.overlay){
      const o=p.overlay
      if(typeof o.enabled!=='boolean'||!overlayEffectIds.includes(o.effect)||
        typeof o.color!=='string'||!/^#[0-9a-f]{6}$/i.test(o.color)||
        !blendModes.includes(o.blend)||
        !(Number.isFinite(o.strength)&&o.strength>=0&&o.strength<=100)||
        !(Number.isFinite(o.decay)&&o.decay>=50&&o.decay<=200))throw Error()
    }
    if(p.version>=3&&p.audio){
      const au=p.audio
      if(typeof au.enabled!=='boolean'||!audioModes.includes(au.mode)||
        typeof au.color!=='string'||!/^#[0-9a-f]{6}$/i.test(au.color)||
        !blendModes.includes(au.blend)||
        !(Number.isFinite(au.sensitivity)&&au.sensitivity>=25&&au.sensitivity<=250))throw Error()
    }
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
let order=[0,1,2],reading=[]
const verify=document.createElement('button')
verify.textContent='Check zones'
verify.hidden=true
$('calibrate').before(verify)
const reference=[[200,0,0],[0,200,0],[0,0,200],[150,150,150]]
let checking=false
function checkZones(on){
  checking=on
  verify.textContent=on?'Resume effect':'Check zones'
  $('calibrate').hidden=on||!device?.canCalibrate
  settings()
  if(device?.canCheckZones)$('info').textContent=on?'QWER + ASDF red · Left green · Middle blue · Right white':'Streaming to '+device.name
  if(!on&&playing&&device?.canCheckZones&&reactive(id)&&![typingRipple,tapShift,splitFlip,colorRipple].includes(id))hit()
}
verify.onclick=()=>checkZones(!checking)
try{
  const saved=JSON.parse(localStorage.getItem('omenRGB'))
  if(Array.isArray(saved)&&saved.slice().sort().join()==='0,1,2')order=saved
}catch{}
$('calibrate').onclick=()=>{
  reading=[]
  $('question').textContent='First test · What color is the keyboard?'
  for(const b of $('answers').children)b.disabled=false
  $('calibration').showModal()
}
for(const b of $('answers').children)b.onclick=()=>{
  reading.push(Number(b.dataset.color))
  b.disabled=true
  if(reading.length===1){
    $('question').textContent='Second test · What color is it now?'
    return
  }
  order=[...reading,[0,1,2].find(v=>!reading.includes(v))]
  try{localStorage.setItem('omenRGB',JSON.stringify(order))}catch{}
  $('calibration').close()
  $('info').textContent='Streaming to HP OMEN · Color order '+order.map(i=>'RGB'[i]).join('')
}
let socket,signature='',liveReset=true,hiddenAt=null,releasing=false
let activityState='off',allAppsChoice=null,appModeActive=false
const allAppsPrefKey='prismflowAllApps'
function loadSavedAllAppsChoice(){
  try{
    const v=localStorage.getItem(allAppsPrefKey)
    return v==='1'||v==='0'?v:null
  }catch{return null}
}
function saveAllAppsChoice(choice){
  allAppsChoice=choice==='1'?'1':'0'
  try{localStorage.setItem(allAppsPrefKey,allAppsChoice)}catch{}
}
allAppsChoice=loadSavedAllAppsChoice()
function wantAllApps(){
  return allAppsChoice==='1'
}
function isTypingRelevant(){
  return id>=0&&(reactive(id)||$('overlayOn').checked)
}
function rgbToHex(rgb,fallback='#57f9ff'){
  if(!Array.isArray(rgb)||rgb.length!==3)return fallback
  return '#'+rgb.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('')
}
function currentLiveSignature(){
  const ov=currentOverlay()
  const au=currentAudio()
  const ovSig=ov?[ov.effect,...ov.color,ov.strength,ov.decay,ov.blend].join(','):'off'
  const auSig=au?[au.mode,...au.color,au.sensitivity,au.blend].join(','):'off'
  return [id,playing,$('speed').value,$('brightness').value,$('first').value,$('second').value,...order,ovSig,auSig].join('/')
}
function restoreDaemonPreset(eff){
  if(!eff||!Number.isInteger(eff.effect)||!effects[eff.effect])return
  const [,,defA,defB]=effects[eff.effect]
  const preset={
    a:eff.colors?.a||defA,
    b:eff.colors?.b||defB,
    speed:Math.max(25,Math.min(200,Math.round((eff.speed??1)*100))),
    brightness:Math.max(0,Math.min(100,Math.round((eff.brightness??1)*100))),
    overlay:eff.overlay?.enabled?{
      enabled:true,
      effect:eff.overlay.effect,
      color:rgbToHex(eff.overlay.color,'#57f9ff'),
      strength:Math.round((eff.overlay.strength??0.85)*100),
      decay:Math.round((eff.overlay.decay??1)*100),
      blend:eff.overlay.blend||'screen'
    }:null,
    audio:eff.audio?.enabled?{
      enabled:true,
      mode:eff.audio.mode,
      color:rgbToHex(eff.audio.color,'#ff2458'),
      sensitivity:Math.round((eff.audio.sensitivity??1.2)*100),
      blend:eff.audio.blend||'screen'
    }:null
  }
  select(eff.effect,preset,{
    preserveLive:true,
    silent:true,
    skipScroll:true,
    skipAudioSub:true,
    skipActivitySync:true,
    hitCount:eff.hitCount,
    playing:eff.playing!==false,
    time:Number.isFinite(eff.time)?eff.time:0
  })
  signature=currentLiveSignature()
  liveReset=false
}
function post(data){
  if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(data))
}
function getFallbackRgb(){
  if(!$('useFallback').checked)return undefined
  const rgb=chroma($('fallbackColor').value).rgb().map(Math.round)
  return device?.canCalibrate?order.map(i=>rgb[i]):rgb
}
function showHandoff(text,warn=false){
  $('handoffText').textContent=text
  $('handoff').classList.toggle('warn',warn)
  $('handoff').hidden=false
}
function hideHandoff(){
  $('handoff').hidden=true
}
$('dismissHandoff').onclick=hideHandoff
$('useFallback').onchange=()=>{
  $('fallbackColor').disabled=!$('useFallback').checked
  $('useFallback').blur()
}
$('persistTray').onchange=()=>{
  post({type:'persist',enabled:$('persistTray').checked})
  $('persistTray').blur()
}
function syncLive(manual){
  if(socket?.readyState!==WebSocket.OPEN||releasing)return
  if(manual){
    post({type:'manual',colors:manual})
    signature=''
    return
  }
  if(id<0||checking||$('calibration').open)return
  const ov=currentOverlay()
  const au=currentAudio()
  const next=currentLiveSignature()
  if(next===signature&&!liveReset)return
  const scale=+$('brightness').value/100
  const payload={
    type:'effect',
    effect:id,
    speed:+$('speed').value/100,
    time:t,
    playing,
    reset:liveReset,
    brightness:scale,
    colors:{a:$('first').value,b:$('second').value},
    order:device?.canCalibrate?order:[0,1,2],
    overlay:ov,
    audio:au,
    palette:palette.map(rgb=>rgb.map(Math.round))
  }
  if(liveReset)payload.hitCount=hitSeq
  post(payload)
  signature=next;liveReset=false
}
function focusLive(){
  post({type:'focus',focused:!document.hidden&&document.hasFocus()})
}
window.addEventListener('focus',focusLive)
window.addEventListener('blur',focusLive)
const defaultStatus='Built-in effects keep playing while minimized.'
function idleStatusText(){
  return appModeActive
    ?'Desktop app · Stops and releases keyboard on close unless tray persistence is enabled.'
    :defaultStatus
}
function updateScopeUi(){
  const live=Boolean(device?.live)
  const typingRelevant=isTypingRelevant()
  const state=live?activityState:'off'
  const showPrompt=live&&typingRelevant&&allAppsChoice===null&&state==='off'
  $('scopePrompt').hidden=!showPrompt
  $('typing').checked=live&&(state==='on'||state==='starting')
  $('typingScope').hidden=!live
  const toggle=$('scopeToggle')
  const retry=$('scopeRetry')
  const pill=$('scopePill')
  toggle.dataset.state=state
  pill.dataset.state=state
  retry.hidden=state!=='error'
  pill.hidden=!(live&&((typingRelevant&&!showPrompt)||state!=='off'))
  if(state==='on'){
    toggle.textContent='All apps · Active'
    pill.textContent='Typing: All apps'
    pill.title='Reacting to key-down activity in all apps (no key names or text). Click to switch to Only in PrismFlow.'
    $('activityState').textContent='All apps · Key-down activity only. No key names, text, or app titles. Ripples start in the middle.'
  }else if(state==='starting'){
    toggle.textContent='Starting…'
    pill.textContent='Typing: Starting…'
    pill.title='Starting local key-down activity helper…'
    $('activityState').textContent='Starting local keyboard activity…'
  }else if(state==='error'){
    toggle.textContent='Unavailable'
    pill.textContent='Typing: Unavailable · Retry'
    pill.title='Background key-down activity could not start. Click to retry.'
    $('activityState').textContent='Keyboard activity unavailable in other apps. Click Retry or continue in PrismFlow only.'
  }else{
    toggle.textContent='Only in PrismFlow · Enable in all apps'
    pill.textContent='Only in PrismFlow · Enable in all apps'
    pill.title='Currently reacts only while PrismFlow is focused. Click to react in all apps (anonymous key-down pulse only).'
    $('activityState').textContent=live&&typingRelevant
      ?'Only in PrismFlow · Typing reacts while PrismFlow is focused. Enable in all apps to react while using other apps.'
      :idleStatusText()
  }
}
function syncTypingActivity(){
  if(!device?.live||socket?.readyState!==WebSocket.OPEN||releasing)return
  const needed=wantAllApps()&&isTypingRelevant()
  if(needed){
    if(activityState==='off'){
      activityState='starting'
      post({type:'activity',enabled:true})
      updateScopeUi()
    }
  }else if(activityState==='on'||activityState==='starting'){
    activityState='off'
    post({type:'activity',enabled:false})
    updateScopeUi()
  }
}
function setTypingScope(enabled,{persistPref=true}={}){
  const want=Boolean(enabled)
  if(persistPref)saveAllAppsChoice(want?'1':'0')
  else allAppsChoice=want?'1':'0'
  if(device?.live&&socket?.readyState===WebSocket.OPEN){
    if(want){
      activityState='starting'
      post({type:'activity',enabled:true})
    }else{
      activityState='off'
      post({type:'activity',enabled:false})
    }
  }else{
    activityState='off'
  }
  updateScopeUi()
}
$('typing').onchange=()=>{
  setTypingScope($('typing').checked)
  $('typing').blur()
}
$('promptAllApps').onclick=()=>{
  setTypingScope(true)
  $('promptAllApps').blur()
}
$('promptStudioOnly').onclick=()=>{
  setTypingScope(false)
  $('promptStudioOnly').blur()
}
$('scopeToggle').onclick=()=>{
  setTypingScope(activityState!=='on'&&activityState!=='starting')
  $('scopeToggle').blur()
}
$('scopeRetry').onclick=()=>{
  setTypingScope(true)
  $('scopeRetry').blur()
}
$('scopePill').onclick=()=>{
  setTypingScope(activityState==='error'||(activityState!=='on'&&activityState!=='starting'))
  $('scopePill').blur()
}
function applySessionState(msg){
  if(typeof msg.frames==='number'&&msg.frames>0)$('info').dataset.frames=String(msg.frames)
  if(typeof msg.persistInTray==='boolean')$('persistTray').checked=msg.persistInTray
  if(typeof msg.activity==='string'){
    activityState=msg.activity
    updateScopeUi()
  }
  if(msg.state==='releasing'){
    releasing=true
    $('status').textContent='Releasing…'
    $('connect').disabled=true
    $('info').textContent=msg.message||'Releasing keyboard…'
  }else if(msg.state==='released'){
    releasing=false
    $('connect').disabled=false
    const note=msg.message||'Released · Control returned to device.'
    const tip=msg.handoff||device?.handoff||''
    output(null,note,true)
    showHandoff(tip?note+' '+tip:note)
  }else if(msg.state==='release_unconfirmed'){
    releasing=false
    $('connect').disabled=false
    const note=msg.message||'Release unconfirmed · Stop or reconnect to verify hardware state.'
    const tip=msg.handoff||device?.handoff||''
    output(null,note,true)
    showHandoff((tip?note+' '+tip:note)+' If lighting looks stuck, reconnect once and click Stop.',true)
  }
}
function connectLive(d,reattach=false){
  if(!reattach){liveReset=true;signature=''}
  releasing=false
  hideHandoff()
  const ws=socket=new WebSocket('ws://'+location.host+'/live')
  ws.onopen=()=>{
    if(socket!==ws)return ws.close()
    if(reattach)post({type:'attach'})
    else post({id:d.id,name:d.name})
    focusLive()
    if(!reattach){
      syncLive()
      if(reactive(id)&&![typingRipple,tapShift,splitFlip,colorRipple].includes(id))post({type:'hit',slot:2})
      syncTypingActivity()
      if($('persistTray').checked)$('persistTray').onchange()
    }
    syncAudioSubscription()
  }
  ws.onmessage=({data})=>{
    if(socket!==ws)return
    if(typeof data==='string'&&data.startsWith('frames:')){$('info').dataset.frames=data.slice(7);return}
    if(data==='activity-ready'){
      activityState='on'
      updateScopeUi()
      return
    }
    if(data==='activity-error'){
      activityState='error'
      updateScopeUi()
      return
    }
    try{
      const msg=JSON.parse(data)
      if(msg.type==='status')applySessionState(msg)
      else if(msg.type==='hit-ack'){
        pendingHits=Math.max(0,pendingHits-1)
        if(msg.effect===id&&Number.isInteger(msg.hitCount)&&pendingHits===0){
          hitSeq=msg.hitCount
          if(hits.length)hits[hits.length-1].seq=hitSeq
          updateCycleHighlight()
        }
      }else if(msg.type==='sync'){
        if(msg.effect===id&&Number.isInteger(msg.hitCount)){
          if(pendingHits===0)hitSeq=msg.hitCount
          else{
            hitSeq=Math.max(hitSeq,msg.hitCount+pendingHits)
            if(hits.length)hits[hits.length-1].seq=hitSeq
          }
          updateCycleHighlight()
        }
      }
      else if(msg.type==='audio'||msg.type==='audio-status')handleAudioMessage(msg)
    }catch{}
  }
  ws.onclose=()=>{if(socket===ws&&!releasing)output(null,'Keyboard disconnected. Scan again.',true)}
}
function stopActiveDevice(){
  if(!device)return
  if(device.live&&socket?.readyState===WebSocket.OPEN){
    releasing=true
    $('status').textContent='Releasing…'
    $('connect').disabled=true
    $('info').textContent='Releasing '+device.name+'…'
    post({type:'stop',fallbackColor:getFallbackRgb()})
    return
  }
  output(null)
}
function output(d,msg,alreadyStopped=false){
  if(socket){const s=socket;socket=null;if(s.readyState<2)s.close()}
  releasing=false
  pendingHits=0
  $('connect').disabled=false
  $('background').hidden=!d?.live
  if(!d?.reattach){
    $('persistTray').checked=false
    activityState='off'
  }
  delete $('info').dataset.frames
  verify.hidden=!d?.canCheckZones
  if(checking)checkZones(false)
  $('calibrate').hidden=!d?.canCalibrate
  if(!d)$('calibration').close()
  if(device?.native&&!device.live&&!d&&!alreadyStopped){
    fetch('/stop',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({id:device.id,fallbackColor:getFallbackRgb()})}).catch(()=>{})
  }
  device=d
  if(d?.live)connectLive(d,Boolean(d.reattach))
  else syncAudioSubscription()
  if(d?.layout&&['0','1','3','4','8','omen'].includes(d.layout))$('layout').value=d.layout
  $('layout').disabled=Boolean(d?.layout==='omen')
  $('status').textContent=d?'Stop streaming':'Connect keyboard'
  $('info').textContent=msg||(d?'Streaming to '+d.name:'Simulator only · Output stopped')
  updateScopeUi()
}
async function scan(){
  $('scan').disabled=true;$('list').replaceChildren()
  $('message').textContent='Scanning HP, Lenovo, ASUS, MSI, Acer, Alienware, Razer, ITE 8291, Dynamic Lighting, and OpenRGB…'
  try{
    const devices=await api('scan')
    $('message').textContent=devices.length?'Choose a keyboard to start streaming. Your current effect and colors will stay active.':'No compatible keyboard found. Ensure OpenRGB SDK is running or close conflicting vendor apps.'
    for(const d of devices){
      const b=document.createElement('button')
      b.className='primary'
      const suffix=d.native?'':' ('+d.points.length+' LEDs)'
      b.textContent='Stream to '+d.name+suffix
      b.onclick=()=>{
        output(d)
        $('devices').close()
        $('connect').blur()
        if(reactive(id)&&![typingRipple,tapShift,splitFlip,colorRipple].includes(id))hit()
      }
      $('list').append(b)
    }
  }catch(e){$('message').textContent=e.message}
  finally{$('scan').disabled=false}
}
$('connect').onclick=()=>{
  if(device)return stopActiveDevice()
  $('devices').showModal();scan()
}
$('scan').onclick=scan
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    hiddenAt=performance.now()
    if(device&&(!device.live||id<0||checking||$('calibration').open))stopActiveDevice()
    else if(device)syncLive()
  }else if(hiddenAt!==null){
    last=performance.now()
    if(playing&&device?.live)t+=(last-hiddenAt)*$('speed').value/100000
    hiddenAt=null
  }
  focusLive()
})
window.addEventListener('pagehide',()=>{
  if(device&&(!$('persistTray').checked||!device.live))output(null)
})
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const sky=$('atmosphere'),brush=sky.getContext('2d')
let nextDraw=0,nextThumb=0
function drawBackdrop(clock){
  const w=Math.min(1440,Math.round(sky.clientWidth*1.2))
  const h=Math.round(sky.clientHeight*w/sky.clientWidth)
  if(!w||!h)return
  if(sky.width!==w||sky.height!==h){sky.width=w;sky.height=h}
  brush.clearRect(0,0,w,h)
  const a=$('first').value,b=id===5?a:$('second').value
  const gradient=brush.createLinearGradient(0,0,w,0)
  gradient.addColorStop(0,a);gradient.addColorStop(.43,b);gradient.addColorStop(.73,b);gradient.addColorStop(1,a)
  brush.globalAlpha=.19
  for(const [x,y,col] of [[.08,.45,a],[.77,.52,b],[.98,.64,a]]){
    const glow=brush.createRadialGradient(w*x,y*h,0,w*x,y*h,h*.59)
    glow.addColorStop(0,col);glow.addColorStop(1,col+'00')
    brush.fillStyle=glow;brush.fillRect(0,0,w,h)
  }
  brush.strokeStyle=gradient
  brush.globalCompositeOperation='lighter'
  for(let side of [1,-1]){
    for(let line=0;line<45;line++){
      const u=line/44
      brush.beginPath()
      for(let p=0;p<=120;p++){
        const x=p/120
        const wave=Math.sin(x*8+clock*.42+u*1.65+side)*.092+
          Math.sin(x*14-clock*.32+u*2.5)*.048
        const y=.52+side*(.195+(u-.5)*.15+wave)
        brush.lineTo(x*w,y*h)
      }
      brush.lineWidth=line%9===0?1.5:.8
      brush.globalAlpha=.035+.22*(1-u)**2
      brush.stroke()
    }
  }
  brush.globalCompositeOperation='source-over'
  brush.globalAlpha=1
}
function drawThumbs(clock,initial=false){
  thumbnails.forEach(({canvas,ctx,colors},i)=>{
    if(!initial&&!visible.has(canvas))return
    const time=reactive(i) ? .09+(clock*.49)% .73 : clock
    const sequence=sequenceFrame(i,time,0)
    const hits=reactive(i)?[{x:.5,y:.5,t:0,seq:1+Math.floor(clock*1.4)}]:[]
    ctx.fillStyle='#090a14'
    ctx.fillRect(0,0,120,80)
    if(i===splitDuo||i===splitFlip){
      const flip=i===splitFlip&&(Math.floor(clock*1.2)&1)===1
      const [,,a,b]=effects[i]
      for(let y=0;y<10;y++)for(let x=0;x<15;x++){
        const left=(x<7)!==flip
        ctx.fillStyle=left?a:b
        ctx.fillRect(x*8+1,y*8+1,6,6)
      }
      return
    }
    if(i===tapShift){
      const col=tapPalette[Math.floor(clock*1.3)%tapPalette.length]
      ctx.fillStyle='rgb('+col.join(',')+')'
      for(let y=0;y<10;y++)for(let x=0;x<15;x++)ctx.fillRect(x*8+1,y*8+1,6,6)
      return
    }
    if(i===colorRipple){
      const col=tapPalette[Math.floor(clock*1.4)%tapPalette.length]
      for(let y=0;y<10;y++)for(let x=0;x<15;x++){
        const v=field(i,(x+.5)/15,(y+.5)/10,time,hits,null)
        ctx.fillStyle='rgb('+col.map(c=>Math.round(9+(c-9)*v)).join(',')+')'
        ctx.fillRect(x*8+1,y*8+1,6,6)
      }
      return
    }
    for(let y=0;y<10;y++)for(let x=0;x<15;x++){
      const v=field(i,(x+.5)/15,(y+.5)/10,time,hits,sequence)
      ctx.fillStyle=colors[Math.round(v*63)]
      ctx.fillRect(x*8+1,y*8+1,6,6)
    }
  })
}
function tick(now){
  requestAnimationFrame(tick)
  if(document.hidden)return
  if(playing)t+=Math.min(100,now-last)*$('speed').value/100000
  last=now
  if(now-painted<30)return
  painted=now
  if(nextDraw===0 || (now>=nextDraw && playing && !reduced.matches)){
    drawBackdrop(reduced.matches?0:t)
    nextDraw=now+75
  }
  if(now>=nextThumb && playing && !reduced.matches){
    drawThumbs(t)
    nextThumb=now+110
  }
  hits=hits.filter(h=>t-h.t<4)
  let previewHits=hits
  if(previewWave){
    const age=(now-previewWave.startMs)/1000
    if(age>=1.15)previewWave=null
    else previewHits=[...hits,{x:previewWave.x,y:previewWave.y,slot:previewWave.slot,t:t-age}]
  }
  const hp=$('layout').value==='omen'
  const n=hp?4:+$('layout').value,lum=+$('brightness').value/100
  const ov=currentOverlay()
  const au=currentAudio()
  const auState=liveAudioState(now)
  const rawPalette=palette.map(rgb=>rgb.map(Math.round))
  const activeColors={a:$('first').value,b:$('second').value}
  const hpColors=checking?reference:hp?(id===-1
    ?omenPoints.map(([x,y])=>videoColor(x,y,.085).map(c=>Math.round(c*lum)))
    :sampleCompositeOmen({effect:id,palette:rawPalette,colors:activeColors,hitCount:hitSeq,overlay:ov,audio:au,brightness:lum,order:[0,1,2]},t,previewHits,auState)):null
  let keyRgb=null
  if(!hp&&id>=0){
    keyRgb=sampleCompositePoints(
      {effect:id,palette:rawPalette,colors:activeColors,hitCount:hitSeq,overlay:ov,audio:au,brightness:lum,order:[0,1,2]},
      keys.map(k=>[k.x,k.y]),n,t,previewHits,auState
    )
  }
  const cache=new Map()
  for(let idx=0;idx<keys.length;idx++){
    const {b,x,y,slot}=keys[idx]
    if(hp){b.style.setProperty('--c','rgb('+hpColors[slot].join(',')+')');continue}
    if(id>=0){
      b.style.setProperty('--c','rgb('+keyRgb[idx].join(',')+')')
      continue
    }
    const z=n?zone(x,n):null
    if(!n||!cache.has(z)){
      const sx=n?z:x,sy=n?.5:y
      const rgb=videoColor(sx,sy,n?1/n:1/15).map(c=>Math.round(c*lum))
      cache.set(z,'rgb('+rgb.join(',')+')')
    }
    b.style.setProperty('--c',cache.get(z))
  }
  if(device?.live&&id>=0&&!checking&&!$('calibration').open){
    syncLive()
  }else if(device&&!busy&&now-sent>=65){
    busy=true;sent=now
    const count=device.points.length
    let colors
    if(device.layout==='omen'){
      colors=device.points.map((_,slot)=>{
        const rgb=hpColors[slot]
        if($('calibration').open)return reading.length?[0,180,0]:[180,0,0]
        return order.map(i=>rgb[i])
      })
    }else{
      colors=id===-1
        ?device.points.map(([x,y])=>videoColor(count<=8?zone(x,count):x,count<=8?.5:y,count<=8?1/count:1/15).map(c=>Math.round(c*lum)))
        :sampleCompositePoints({effect:id,palette:rawPalette,colors:activeColors,hitCount:hitSeq,overlay:ov,audio:au,brightness:lum,order:[0,1,2]},device.points,count<=8?count:0,t,hits,auState)
    }
    if(device.live){syncLive(colors);busy=false}
    else api('frame',{id:device.id,colors}).catch(e=>output(null,e.message)).finally(()=>busy=false)
  }
}
select(location.hash==='#typing'?typingRipple:0)
drawThumbs(.55,true)
new ResizeObserver(()=>{nextDraw=0}).observe(sky)
fetch('/health').then(r=>r.ok?r.json():null).then(h=>{
  if(h?.appMode){
    appModeActive=true
    updateScopeUi()
  }
  const s=h?.session
  if(s?.state==='streaming'&&s.device){
    if(s.effect&&Number.isInteger(s.effect.effect))restoreDaemonPreset(s.effect)
    activityState=s.activity||'off'
    output({...s.device,reattach:true},'Reconnected to '+s.device.name)
    $('persistTray').checked=Boolean(s.persistInTray)
    updateScopeUi()
  }
}).catch(()=>{})
tick(performance.now())

