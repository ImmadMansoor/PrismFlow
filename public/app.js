import {keyPreview} from './preview.js'
import {balanceEditor} from './balance.js'
import {icons} from './icons.js'
import {applyOutputStage,hexToRgb,effects,field,zone,reactive,steadyEffect,sequenceFrame,omenZone,omenPoints,typingRipple,tapShift,splitDuo,splitFlip,colorRipple,tapPalette,overlayEffectIds,blendModes,audioModes,audioFrame,sampleCompositeOmen,sampleCompositePoints} from './engine.js'
import {board,validPaint,paintPixels} from './board.js'
import {paintEditor} from './paint.js'
import {video,videoColor,importVideo,releaseVideo} from './video.js'
const $=id=>document.getElementById(id)
function iconElement(name){
  const create=(tag,attrs)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value)
    return node
  }
  const svg=create('svg',{viewBox:'0 0 24 24',width:24,height:24,fill:'none',stroke:'currentColor',
    'stroke-linecap':'round','stroke-linejoin':'round','stroke-width':2,'aria-hidden':'true',
    'data-lucide':name,class:'lucide lucide-'+name})
  for(const [tag,attrs] of icons[name])svg.append(create(tag,attrs))
  return svg
}
const keys=[],codes=new Map()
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
  if(checking||editor.full||$('calibration').open||id<0||releasing)return
  if(!playing) play(true)
  if(device?.live){
    // Sync any pre-press state (like resume from pause or slider changes) BEFORE incrementing hitSeq!
    syncLive()
  }
  // A press just after an idle wait must start at the first visible frame.
  if(playing&&!hits.length&&steadyEffect(id,$('audioOn').checked,$('overlayOn').checked,false)){
    last=performance.now()
  }
  wakePreview()
  hitSeq++
  hits.push({x,y,t,slot,seq:hitSeq})
  hits=hits.slice(-24)
  updateCycleHighlight()
  if(device?.live&&socket?.readyState===WebSocket.OPEN){
    pendingHits++
    post({type:'hit',x,y,slot:slot??omenZone('',x)})
  }
}
const rows=Array.from({length:6},()=>{
  const row=document.createElement('div')
  row.className='row'
  $('mainKeys').append(row)
  return row
})
for(const def of board){
  const b=document.createElement('button')
  const key={...def,b}
  b.className='key'
  b.tabIndex=-1
  b.textContent=key.label
  b.dataset.code=key.code
  b.setAttribute('aria-label',key.pad?'Numpad '+key.label:key.label)
  b.style.setProperty('--width',key.width)
  if(key.pad){
    b.style.gridArea=(key.row+1)+' / '+(key.col+1)+' / span '+key.height+' / span '+key.width
    $('numpad').append(b)
  }else rows[key.row].append(b)
  keys.push(key)
  codes.set(key.code,key)
  b.onclick=e=>{
    if(editor.active){
      if(!e.detail)editor.choose(key,e.shiftKey)
    }else{hit(key.x,key.y,key.slot);b.blur()}
  }
}
const drawKeys=keyPreview($('keyboard'),keys)
const keyPoints=keys.map(({x,y})=>[x,y])
// One reusable CSS value per sample, bounded by the keyboard size.
const cssColors=new Array(keys.length)
const previousRgb=new Int32Array(keys.length).fill(-1)
// Each horizontal zone has one sample, even when it covers dozens of keys.
const zoneLayouts=new Map()
function zoneLayout(n){
  if(!zoneLayouts.has(n)){
    const points=Array.from({length:n},(_,i)=>[(i+.5)/n,.5])
    const indices=keys.map(k=>Math.min(n-1,Math.floor(k.x*n)))
    zoneLayouts.set(n,{points,indices,representatives:points.map((_,i)=>indices.indexOf(i))})
  }
  return zoneLayouts.get(n)
}
const editor=paintEditor(keys,updateHint)
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.repeat||e.ctrlKey||e.metaKey||e.altKey||
     document.querySelector('dialog[open]')||e.target.matches('input,select,textarea,[contenteditable]')||
     (e.target.closest('button,summary,a')&&[' ','Enter'].includes(e.key)))return
  if(editor.active&&e.key==='Escape'){
    e.preventDefault()
    if(editor.cancelSelection())return
    editor.open(false)
    $('editColors').focus()
    return
  }
  if(['Tab','Escape','Shift','Alt'].includes(e.key))return
  const key=codes.get(e.code)
  if(!key)return
  if(editor.active){e.preventDefault();editor.choose(key,e.shiftKey);return}
  if(!$('burst').disabled){e.preventDefault();hit(key.x,key.y,key.slot)}
})
function currentOverlay(){
  if(id<0||!$('overlayOn').checked)return null
  return {
    enabled:true,
    effect:+$('overlayEffect').value,
    color:hexToRgb($('overlayColor').value),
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
    color:hexToRgb($('audioColor').value),
    sensitivity:+$('audioSens').value/100,
    blend:$('audioBlend').value
  }
}
let audioTelemetry=null,pausedAudio=null,previewAudioWs=null
function resetAudio(){
  audioTelemetry=null
  pausedAudio=null
  $('audioMeterFill').style.width='0%'
  $('audioBar').classList.remove('beat')
  $('audioStatus').textContent='WASAPI loopback · System output only (no mic)'
}
function syncAudioSubscription(){
  const want=id>=0&&$('audioOn').checked
  if(!want)resetAudio()
  if(device?.live&&socket?.readyState===WebSocket.OPEN){
    post({type:'audio-sub',enabled:want})
    if(previewAudioWs){try{previewAudioWs.close()}catch{};previewAudioWs=null}
    return
  }
  if(!want){
    if(previewAudioWs){try{previewAudioWs.close()}catch{};previewAudioWs=null}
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
  ws.onclose=()=>{
    if(previewAudioWs!==ws)return
    previewAudioWs=null
    resetAudio()
    $('audioStatus').textContent='Connection lost. Toggle Audio sync to reconnect.'
  }
}
function handleAudioMessage(msg){
  if(!$('audioOn').checked)return
  if(msg.type==='audio'){
    const now=performance.now()
    audioTelemetry={...msg,beatAt:msg.beat?now:audioTelemetry?.beatAt??-1}
    $('audioMeterFill').style.width=Math.round(Math.min(1,msg.level*1.25)*100)+'%'
    $('audioBar').classList.toggle('beat',audioTelemetry.beatAt>=0&&(now-audioTelemetry.beatAt)<150)
  }else if(msg.type==='audio-status'){
    if(msg.status==='on')$('audioStatus').textContent='Live · Listening to Windows playback (WASAPI loopback)'
    else if(msg.status==='starting')$('audioStatus').textContent='Starting WASAPI loopback audio…'
    else if(msg.status==='error'){
      resetAudio()
      $('audioStatus').textContent='Audio capture unavailable on this device.'
    }
    else $('audioStatus').textContent='WASAPI loopback · System output only (no mic)'
  }
}
let paletteKey=''
function settings(){
  editor.showSolid(id===5&&!checking)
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
  $('first').setAttribute('aria-label',lblA.endsWith('color')||lblA==='Color'?lblA:lblA+' color')
  $('second').setAttribute('aria-label',lblB+' color')
  document.body.style.setProperty('--a',a)
  for(const key of ['speed','brightness','overlayStrength','overlayDecay','audioSens']){
    const slider=$(key)
    slider.style.setProperty('--fill',100*(slider.value-slider.min)/(slider.max-slider.min)+'%')
  }
  const key=id+':'+a+b
  if(key!==paletteKey){
    paletteKey=key
    backdropDirty=true
    const floor=paletteReactive(id)&&b.toLowerCase()==='#000000'?'#000000':'#030411'
    palette=chroma.scale([floor,b,a,chroma.mix(a,'white',.48)]).domain([0,.38,.83,1]).colors(256,'rgb')
    if(id===5)palette[255]=chroma(a).rgb()
    palette=palette.map(rgb=>rgb.map(Math.round))
  }
  updateHint()
  updateScopeUi()
}
function updateHint(){
  $('title').textContent=editor.title||effects[id]?.[0]||'Video loop'
  $('burst').disabled=checking||editor.full||([5,splitDuo].includes(id)&&!$('overlayOn').checked)||id===-1
  $('hint').textContent=id===-1?'Looping colors from your video'
    :checking?'Check the four zone colors on your keyboard'
    :editor.full&&id===5?($('overlayOn').checked||$('audioOn').checked
      ?'Fixed colors · Choose One color to resume reactive effects'
      :'Choose a template or open Key colors to customize it')
    :editor.full?'Fixed colors · Erase a selection to reveal '+effects[id][0]
    :$('overlayOn').checked?'Type or click a key to preview the typing effect'
    :id===5?'Choose a color or enable On typing'
    :id===1?'Type or click a key for a wave. Set Base glow to black for dark keys between waves.'
    :id===typingRipple?'Type to light a zone. Stop typing and it fades.'
    :id===splitDuo?'Choose two colors or swap the halves'
    :id===splitFlip?'Type or click a key to flip the colors'
    :id===tapShift?'Type or click a key to change colors'
    :id===colorRipple?'Each keypress starts a ripple in a new color'
    :'Type or click a key to trigger a wave'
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
function shouldPreviewHit(){
  if([typingRipple,tapShift,splitFlip,colorRipple].includes(id))return false
  if($('overlayOn').checked)return !fixedCycleEffects.has(+$('overlayEffect').value)
  return reactive(id)
}
function select(i,p,opts={}){
  if(id===-1&&i!==-1)releaseVideo()
  liveReset=!opts.preserveLive
  if(checking)checkZones(false,false)
  if(p?.paint){
    $('layout').value=p.paint.layout
    editor.configure(p.paint.layout,device,p.paint.colors)
  }else if(p||i===-1||opts.reset||editor.full)editor.reset()
  if(i===-1)editor.open(false)
  $('editColors').hidden=i===-1
  id=i;hits=[];hitSeq=Number.isInteger(opts.hitCount)&&opts.hitCount>=0?opts.hitCount:0;pendingHits=0;previewWave=null;t=opts.time??0
  const [,,a,b]=effects[i]||[null,null,'#ffffff','#000000']
  $('first').value=p?.a||a;$('second').value=p?.b||b
  $('speed').value=p?.speed??100
  if(!opts.keepBrightness)$('brightness').value=p?.brightness??85
  applyOverlayControls(p?.overlay)
  applyAudioControls(p?.audio,Boolean(opts.skipAudioSub))
  $('colors').hidden=i===-1
  $('second').disabled=i===5
  $('swap').disabled=i===5
  $('save').disabled=i===-1
  effectButtons.forEach((b,j)=>{
    b.classList.toggle('active',i===j)
    b.setAttribute('aria-pressed',String(i===j))
  })
  $('import').classList.toggle('active',i===-1)
  if(p&&!opts.skipScroll){clearFilters();revealEffect(i)}
  settings()
  if(!opts.silent&&shouldPreviewHit())hit()
  if(i===-1)video.currentTime=0
  play(opts.playing!==false)
  if(!opts.skipActivitySync)syncTypingActivity()
}
const thumbnails=[],effectButtons=[]
function revealEffect(i){
  const list=$('effects'),btn=effectButtons[i]
  const top=btn.getBoundingClientRect().top-list.getBoundingClientRect().top
  if(top<0)list.scrollTop+=top
  else if(top+btn.offsetHeight>list.clientHeight)list.scrollTop+=top+btn.offsetHeight-list.clientHeight
}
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
  effectButtons.push(btn)
  btn.onclick=e=>{
    select(i,null,{keepBrightness:i===5})
    if(e.detail)btn.blur()
  }
  observe.observe(canvas)
})
// Keep visual order and keyboard navigation aligned without changing preset IDs.
$('effects').append(...effectButtons.slice(typingRipple),...effectButtons.slice(0,typingRipple))
function filterEffects(){
  const group=$('group').value
  const query=$('search').value.trim().toLowerCase()
  $('effects').scrollTop=0
  for(const [i,b] of effectButtons.entries()){
    const category=reactive(i)?'reactive':effects[i][4]?'sequence':'ambient'
    b.hidden=(group!=='all'&&group!==category)||!b.textContent.toLowerCase().includes(query)
  }
  const count=$('effects').querySelectorAll('button:not([hidden])').length
  $('effectCount').textContent=count
  $('empty').hidden=count>0
}
function clearFilters(){
  $('group').value='all';$('search').value='';filterEffects()
}
$('clearSearch').onclick=()=>{clearFilters();$('search').focus()}
$('search').oninput=filterEffects
$('swap').onclick=()=>{
  const a=$('first').value
  $('first').value=$('second').value
  $('second').value=a
  settings()
}
function expand(){
  const full=document.body.classList.toggle('focus')
  for(const el of document.querySelectorAll('header,aside,.config,#background,#handoff,footer'))el.inert=full
  const btn=$('expand')
  btn.title=full?'Exit expanded preview':'Expand preview'
  btn.setAttribute('aria-label',btn.title)
  btn.replaceChildren(iconElement(full?'minimize':'maximize'))
  btn.focus({preventScroll:true})
  backdropDirty=true
}
$('expand').onclick=expand
document.addEventListener('keydown',e=>{
  if(!e.defaultPrevented&&e.key==='Escape'&&document.body.classList.contains('focus'))expand()
})
$('group').onchange=()=>{filterEffects();$('group').blur()}
function play(run){
  if(playing!==run)pausedAudio=run?null:audioFrame(audioTelemetry,performance.now())
  playing=run
  document.body.classList.toggle('paused',!run)
  if(id===-1&&run)video.play().catch(()=>{});else video.pause()
  const button=$('play')
  const icon=run?'pause':'play'
  if(button.firstElementChild?.dataset.lucide!==icon){
    button.replaceChildren(iconElement(icon))
  }
  button.setAttribute('aria-label',run?'Pause preview':'Play preview')
  $('mode').textContent=run?'Live preview':'Paused'
}
$('first').oninput=()=>{
  if(id===5&&editor.full)editor.clear()
  settings()
}
for(const name of ['second','speed','brightness','overlayColor','overlayStrength','overlayDecay','audioColor','audioSens'])$(name).oninput=settings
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
$('reset').onclick=()=>select(id,null,{reset:true})
$('layout').onchange=()=>{
  editor.configure($('layout').value,null,id<0?{}:undefined)
  $('layout').blur()
}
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
    version:editor.value?4:hasAudio?3:hasOverlay?2:1,
    paint:editor.value??undefined,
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
  link.download=$('title').textContent+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
$('load').onclick=()=>$('preset').click()
$('preset').onchange=async e=>{
  try{
    const f=e.target.files[0];if(!f)return
    if(f.size>8192)throw Error()
    const p=JSON.parse(await f.text())
    if(![1,2,3,4].includes(p.version)||!Number.isInteger(p.id)||!effects[p.id]||
      ![p.a,p.b].every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c))||
      !(Number.isFinite(p.speed)&&p.speed>=25&&p.speed<=200&&Number.isFinite(p.brightness)&&p.brightness>=0&&p.brightness<=100))throw Error()
    if(p.version===4?!validPaint(p.paint):p.paint!=null)throw Error()
    if(p.paint&&device&&p.paint.layout!==device.layout){
      alert('These key colors use a different keyboard layout. Stop streaming to preview this preset.')
      return
    }
    if((p.version<2&&p.overlay!=null)||(p.version<3&&p.audio!=null))throw Error()
    if(p.overlay!=null){
      const o=p.overlay
      if(typeof o.enabled!=='boolean'||!overlayEffectIds.includes(o.effect)||
        typeof o.color!=='string'||!/^#[0-9a-f]{6}$/i.test(o.color)||
        !blendModes.includes(o.blend)||
        !(Number.isFinite(o.strength)&&o.strength>=0&&o.strength<=100)||
        !(Number.isFinite(o.decay)&&o.decay>=50&&o.decay<=200))throw Error()
    }
    if(p.audio!=null){
      const au=p.audio
      if(typeof au.enabled!=='boolean'||!audioModes.includes(au.mode)||
        typeof au.color!=='string'||!/^#[0-9a-f]{6}$/i.test(au.color)||
        !blendModes.includes(au.blend)||
        !(Number.isFinite(au.sensitivity)&&au.sensitivity>=25&&au.sensitivity<=250))throw Error()
    }
    select(p.id,p)
    if(p.paint)editor.open(true)
  }catch{alert('Choose a valid PrismFlow JSON preset.')}
  finally{e.target.value=''}
}
async function api(path,data={}){
  const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  const value=await res.json()
  if(!res.ok)throw Error(value.error)
  return value
}
const balance=balanceEditor()
// Keep only keyboard corrections in the local desktop profile. Device scan IDs change.
function shareCorrections(){
  if(!appModeActive)return
  try{
    const corrections={order}
    for(const key of Object.keys(localStorage)){
      if(key.startsWith('prismflow.rgb.v1:'))corrections[key]=JSON.parse(localStorage.getItem(key))
    }
    fetch('/desktop/colors',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},
      body:JSON.stringify(corrections)}).catch(()=>{})
  }catch{}
}
$('balanceSave').addEventListener('click',()=>{if(!$('balanceDialog').open)shareCorrections()})
let order=[0,1,2],reading=[]
const verify=document.createElement('button')
verify.textContent='Check zones'
verify.hidden=true
$('calibrate').before(verify)
const reference=[[200,0,0],[0,200,0],[0,0,200],[150,150,150]]
let checking=false
function checkZones(on,replay=true){
  checking=on
  if(on)editor.open(false)
  $('editColors').disabled=on
  verify.textContent=on?'Resume effect':'Check zones'
  $('calibrate').hidden=on||!device?.canCalibrate
  $('balance').disabled=on
  settings()
  if(device?.canCheckZones)$('info').textContent=on?'QWER + ASDF red · Left green · Middle blue · Right white':'Streaming to '+device.name
  if(!on&&replay&&playing&&device?.canCheckZones&&shouldPreviewHit())hit()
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
  shareCorrections()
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
  return [id,playing,$('speed').value,$('brightness').value,$('first').value,$('second').value,...order,JSON.stringify(balance.current),ovSig,auSig,editor.revision].join('/')
}
function restoreDaemonPreset(eff){
  if(!eff||!Number.isInteger(eff.effect)||!effects[eff.effect])return
  const [,,defA,defB]=effects[eff.effect]
  const preset={
    paint:eff.paint,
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
  return applyOutputStage(rgb,1,device?.canCalibrate?order:undefined,balance.current)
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
// A tray handoff must be confirmed by the controller on this same socket
// before the window closes. A checked box alone is not confirmation.
const trayButton=$('runInTray')
let trayTimer
function cancelTrayRequest(){
  clearTimeout(trayTimer)
  trayTimer=null
  trayButton.disabled=false
  $('persistTray').disabled=false
}
function trayAvailable(){
  return appModeActive&&device?.live&&id>=0&&!checking&&!releasing
}
trayButton.onclick=()=>{
  if(!trayAvailable()||trayTimer||socket?.readyState!==WebSocket.OPEN)return
  syncLive()
  trayButton.disabled=$('persistTray').disabled=true
  trayTimer=setTimeout(()=>{
    cancelTrayRequest()
    showHandoff('Tray mode was not confirmed. The studio is staying open.',true)
    $('handoff').scrollIntoView({block:'nearest'})
  },3500)
  post({type:'persist',enabled:true})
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
  const next=currentLiveSignature()
  if(next===signature&&!liveReset)return
  const ov=currentOverlay()
  const au=currentAudio()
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
    calibration:balance.current,
    overlay:ov,
    audio:au,
    paint:editor.value,
    palette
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
  trayButton.hidden=!trayAvailable()
  if(trayButton.hidden&&trayTimer)cancelTrayRequest()
  const live=Boolean(device?.live)
  const typingRelevant=isTypingRelevant()
  const state=live?activityState:'off'
  const showPrompt=live&&typingRelevant&&allAppsChoice===null&&state==='off'
  $('scopePrompt').hidden=!showPrompt
  $('typing').checked=live&&(state==='on'||state==='starting')
  $('typing').disabled=!typingRelevant&&state==='off'
  $('typingScope').hidden=!live||(!typingRelevant&&state==='off')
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
    toggle.textContent='Only in PrismFlow'
    pill.textContent='Enable in all apps'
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
  if(msg.transportChanged&&msg.effect?.effect===id){
    const synced=signature===currentLiveSignature()
    t=msg.effect.time
    last=performance.now()
    if(document.hidden)hiddenAt=last
    play(msg.playing)
    if(synced)signature=currentLiveSignature()
  }
  if(typeof msg.frames==='number'&&msg.frames>0)$('info').dataset.frames=String(msg.frames)
  if(typeof msg.persistInTray==='boolean')$('persistTray').checked=msg.persistInTray
  if(typeof msg.activity==='string'){
    activityState=msg.activity
    updateScopeUi()
  }
  if(trayTimer&&msg.state==='streaming'&&msg.persistInTray&&msg.device?.id===device?.id&&trayAvailable()){
    cancelTrayRequest()
    // Some browser hosts require users to close their own windows.
    showHandoff('Tray mode is on. Close this window to free memory. Double-click the PrismFlow tray icon to reopen.')
    window.close()
    if(!window.closed)$('handoff').scrollIntoView({block:'nearest'})
  }
  if(msg.state==='releasing'){
    cancelTrayRequest()
    trayButton.hidden=true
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
      if(playing&&shouldPreviewHit())hit()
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
      if(msg.type==='status'||msg.type==='sync')wakePreview()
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
  ws.onclose=()=>{
    if(socket!==ws)return
    const note=releasing?'Release unconfirmed. The connection closed before confirmation.':'Keyboard disconnected. Scan again.'
    output(null,note,true)
    showHandoff(note,true)
  }
}
function stopActiveDevice(){
  cancelTrayRequest()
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
function output(d,msg,alreadyStopped=false,restored){
  cancelTrayRequest()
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
  checking=false
  verify.textContent='Check zones'
  $('calibrate').hidden=!d?.canCalibrate
  if(!d)$('calibration').close()
  if(device?.native&&!device.live&&!d&&!alreadyStopped){
    fetch('/stop',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({id:device.id,fallbackColor:getFallbackRgb()})}).catch(()=>{})
  }
  device=d
  $('balance').disabled=false
  balance.connect(d,restored?.calibration)
  if(d?.canCalibrate&&restored?.order)order=restored.order
  if(d?.live)connectLive(d,Boolean(d.reattach))
  else syncAudioSubscription()
  if(d?.layout&&[...$('layout').options].some(o=>o.value===d.layout))$('layout').value=d.layout
  $('layout').disabled=Boolean(d)
  $('editColors').disabled=false
  editor.configure($('layout').value,d)
  if(d?.reattach)signature=currentLiveSignature()
  $('status').textContent=d?'Stop streaming':'Connect keyboard'
  $('info').textContent=msg||(d?'Streaming to '+d.name:'Simulator only · Output stopped')
  settings()
}
async function scan(){
  $('scan').disabled=true;$('list').replaceChildren()
  $('message').textContent='Checking connected keyboards and OpenRGB…'
  try{
    const devices=await api('scan')
    $('message').textContent=devices.length?'Choose a keyboard to stream the current effect.':'No compatible keyboard found. Ensure OpenRGB SDK is running or close conflicting vendor apps.'
    for(const d of devices){
      const b=document.createElement('button')
      b.className='primary'
      const suffix=d.native?'':' ('+d.points.length+' LEDs)'
      b.textContent='Stream to '+d.name+suffix
      b.onclick=()=>{
        output(d)
        $('devices').close()
        $('connect').blur()
        if(!d.live&&playing&&shouldPreviewHit())hit()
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
    clearTimeout(idleTimer)
    cancelAnimationFrame(scheduledFrame)
    scheduledFrame=0
    // Release backing stores while minimized. Rebuild from effect parameters on return.
    sky.width=sky.height=0
    backdropDirty=true
    for(const {canvas} of thumbnails)canvas.width=canvas.height=0
    if(device&&(!device.live||id<0||checking||$('calibration').open))stopActiveDevice()
    else if(device)syncLive()
  }else if(hiddenAt!==null){
    for(const {canvas} of thumbnails){canvas.width=120;canvas.height=80}
    drawThumbs(t,true)
    last=performance.now()
    if(playing&&device?.live)t+=(last-hiddenAt)*$('speed').value/100000
    hiddenAt=null
  }
  focusLive()
})
window.addEventListener('pagehide',()=>{
  if($('balanceDialog').open){
    balance.cancel()
    if(device?.live&&$('persistTray').checked)syncLive()
  }
  if(device&&(!$('persistTray').checked||!device.live))output(null)
})
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const sky=$('atmosphere'),brush=sky.getContext('2d')
let backdropDirty=true,nextThumb=0
function drawBackdrop(){
  const w=Math.min(720,sky.clientWidth)
  const h=Math.min(480,sky.clientHeight)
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
    for(let line=0;line<24;line++){
      const u=line/23
      brush.beginPath()
      for(let p=0;p<=64;p++){
        const x=p/64
        const wave=Math.sin(x*8+u*1.65+side)*.092+
          Math.sin(x*14+u*2.5)*.048
        const y=.52+side*(.195+(u-.5)*.15+wave)
        brush.lineTo(x*w,y*h)
      }
      brush.lineWidth=line%6===0?1.2:.72
      brush.globalAlpha=.035+.22*(1-u)**2
      brush.stroke()
    }
  }
  brush.globalCompositeOperation='source-over'
  brush.globalAlpha=1
}
function drawThumbs(clock,initial=false){
  thumbnails.forEach(({canvas,ctx,colors},i)=>{
    if(!initial&&(!visible.has(canvas)||!effectButtons[i].matches(':hover, :focus-visible')))return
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
let scheduledFrame=0,idleTimer=0
function wakePreview(){
  clearTimeout(idleTimer)
  if(!scheduledFrame&&!document.hidden)scheduledFrame=requestAnimationFrame(tick)
}
function tick(now){
  scheduledFrame=0
  if(document.hidden)return
  const still=!previewWave&&(!playing||checking||id>=0&&(editor.full||
    steadyEffect(id,$('audioOn').checked,$('overlayOn').checked,hits.length)))
  // Keep manual device output responsive. The daemon handles its own keep-alives.
  if(still&&(!device||device.live&&id>=0&&!checking&&!$('calibration').open)){
    idleTimer=setTimeout(wakePreview,400)
  }else wakePreview()
  if(playing)t+=Math.max(0,Math.min(still?500:100,now-last))*$('speed').value/100000
  last=now
  // Only pace the on-screen preview. Manual output shares this loop, so keep
  // its original cadence. The live lighting service has an independent clock.
  const manual=device&&(!device.live||id<0||checking||$('calibration').open)
  const interval=manual?30:1000/20
  if(!still&&now-painted<interval-.5)return
  painted=still||manual||now-painted>interval*2?now:painted+interval
  // The backdrop only depends on the palette and the stage size.
  if(backdropDirty){
    drawBackdrop()
    backdropDirty=false
  }
  if(now>=nextThumb && !still && !reduced.matches){
    drawThumbs(t)
    nextThumb=now+160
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
  const auState=playing?audioFrame(audioTelemetry,now):pausedAudio
  const activeColors={a:$('first').value,b:$('second').value}
  const hpVideo=hp&&id===-1&&!checking?omenPoints.map(([x,y])=>videoColor(x,y,.085)):null
  const hpColors=checking?reference:hp?(id===-1
    ?hpVideo.map(rgb=>applyOutputStage(rgb,lum))
    :sampleCompositeOmen({effect:id,palette,paintRgb:editor.pixels,colors:activeColors,hitCount:hitSeq,overlay:ov,audio:au,brightness:lum,order:[0,1,2]},t,previewHits,auState)):null
  const zones=!hp&&n?zoneLayout(n):null
  const points=zones?.points??keyPoints
  let rgb=hpColors
  if(!hp){
    const pixels=editor.pixels
    const paintRgb=zones&&pixels?zones.representatives.map(i=>pixels[i]):pixels
    rgb=id<0?points.map(([x,y])=>videoColor(x,y,n?1/n:1/15).map(c=>Math.round(c*lum)))
      :sampleCompositePoints({effect:id,palette,paintRgb,colors:activeColors,hitCount:hitSeq,
          overlay:ov,audio:au,brightness:lum,order:[0,1,2]},points,n,t,previewHits,auState)
  }
  for(let i=0;i<rgb.length;i++){
    const c=rgb[i]
    const value=c[0]*65536+c[1]*256+c[2]
    if(previousRgb[i]===value)continue
    previousRgb[i]=value
    cssColors[i]='rgb('+c.join(',')+')'
  }
  for(let idx=0;idx<keys.length;idx++){
    const key=keys[idx]
    const color=cssColors[hp?key.slot:zones?zones.indices[idx]:idx]
    if(key.lastColor===color)continue
    key.b.dataset.rgb=color
    key.lastColor=color
  }
  drawKeys(!still&&!editor.active)
  if(device?.live&&id>=0&&!checking&&!$('calibration').open){
    syncLive()
  }else if(device&&!busy&&now-sent>=65){
    busy=true;sent=now
    const count=device.points.length
    const calibration=balance.current
    let colors
    if(device.layout==='omen'){
      colors=device.points.map((_,slot)=>{
        const rgb=hpColors[slot]
        if($('calibration').open)return reading.length?[0,180,0]:[180,0,0]
        if(hpVideo)return applyOutputStage(hpVideo[slot],lum,order,calibration)
        return applyOutputStage(rgb,1,order,checking?null:calibration)
      })
    }else{
      colors=id===-1
        ?device.points.map(([x,y])=>applyOutputStage(videoColor(count<=8?zone(x,count):x,count<=8?.5:y,count<=8?1/count:1/15),lum,undefined,calibration))
        :sampleCompositePoints({effect:id,palette,calibration,paintRgb:paintPixels(editor.value,count<=8?device.points.map((_,i)=>'z'+i):device.keyMap||[]),colors:activeColors,hitCount:hitSeq,overlay:ov,audio:au,brightness:lum,order:[0,1,2]},device.points,count<=8?count:0,t,hits,auState)
    }
    if(device.live){syncLive(colors);busy=false}
    else api('frame',{id:device.id,colors}).catch(e=>output(null,e.message)).finally(()=>busy=false)
  }
}
for(const el of document.querySelectorAll('i[data-lucide]'))el.replaceWith(iconElement(el.dataset.lucide))
editor.configure($('layout').value)
select(location.hash==='#typing'?typingRipple:0)
drawThumbs(.55,true)
for(const name of ['input','change','click','keydown','close','visibilitychange','pointerup']){
  document.addEventListener(name,wakePreview,true)
}
new ResizeObserver(()=>{backdropDirty=true;wakePreview()}).observe(sky)
fetch('/health').then(r=>r.ok?r.json():null).then(h=>{
  if(h?.appMode){
    appModeActive=true
    if(h.desktop)shareCorrections()
    updateScopeUi()
  }
  const s=h?.session
  if(s?.state==='streaming'&&s.device){
    if(s.effect&&Number.isInteger(s.effect.effect))restoreDaemonPreset(s.effect)
    activityState=s.activity||'off'
    output({...s.device,reattach:true},'Reconnected to '+s.device.name,false,s.effect)
    $('persistTray').checked=Boolean(s.persistInTray)
    updateScopeUi()
  }
}).catch(()=>{})
wakePreview()

