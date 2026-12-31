import {computeFrameInto,crest} from './fizz.js'

export const effects=[
  ['Tidal wave','waves','#20e3fa','#8662ff'],
  ['Ripple','radio','#37ffbf','#2487fd'],
  ['Embers','flame','#ffca58','#fb3659'],
  ['Aurora','orbit','#a8ff73','#03c8ba'],
  ['Heartbeat','activity','#ffc1fb','#eb30ad'],
  ['Solid','sun','#c2a1ff','#9677ff'],
  ['Outward ripple','circle-dot','#57f9ff','#1265df'],
  ['Inward ripple','focus','#ffcd68','#fc436c'],
  ['Echo rings','disc','#6bffe1','#6351fd'],
  ['Slash','slash','#fff49d','#ff561a'],
  ['Cross slash','x','#ffb3ff','#cb12b3'],
  ['Diamond','diamond','#a4ff83','#18adce'],
  ['Afterglow','sparkles','#ff68af','#642cff'],
  ['Split beam','split','#8affed','#1388ff'],
  ['Comet chase','orbit','#ffdc79','#df4a33','chase'],
  ['Marquee','gallery-horizontal','#ccff73','#209651','marquee'],
  ['Typewriter','keyboard','#adeaff','#1279f1','typewriter'],
  ['Silk wave','wind','#ffc4f4','#8e3fff','wave'],
  ['Flag wave','flag','#ffcf86','#df3268','flag-wave'],
  ['Scanner','scan-line','#91ff89','#00b491','chase'],
  ['Typing ripple','radio','#38f5ff','#6041ff'],
  ['Tap color shift','palette','#ff2a6d','#05d9e8'],
  ['Split duo','columns-2','#ff1e3c','#1e7bff'],
  ['Split flip','repeat','#ff1e3c','#1e7bff'],
  ['Color-cycle ripple','sparkles','#ff2a6d','#00f5d4']
]
export const typingRipple=20
export const tapShift=21
export const splitDuo=22
export const splitFlip=23
export const colorRipple=24
export const reactive=id=>id===1||(id>=6&&id<=13)||id===typingRipple||id===tapShift||id===splitFlip||id===colorRipple
// Both the desktop preview and hardware can wait between frames until a hit
// arrives. An active audio layer always needs sampling on unpainted keys.
export function steadyEffect(effect,audio,overlay,hasHits){
  if(audio)return false
  if(reactive(effect))return !hasHits
  return (effect===5||effect===splitDuo)&&(!overlay||!hasHits)
}
export const overlayEffectIds=[typingRipple,tapShift,colorRipple,6,7,8,12,9]
export const blendModes=['screen','add','max','alpha']
export const audioModes=['beat-pulse','spectrum','bass-wave','color-drop']

export const tapPalette=[
  [255,30,60],   // crimson red
  [30,123,255],  // electric blue
  [0,242,255],   // hyper cyan
  [176,66,255],  // neon violet
  [36,255,148],  // emerald mint
  [255,196,24],  // solar gold
  [255,48,208],  // hot magenta
  [255,102,24]   // blazing orange
]

const dropPalette=[
  [255,28,78],   // crimson bass drop
  [248,252,255], // crisp white flash
  [46,244,255],  // icy cyan hit
  [170,84,255],  // ultraviolet pulse
  [64,255,176]   // neon mint accent
]

// A broad crest remains visible across multiple ~120 ms OMEN writes.
// Attenuate the previous ring so a typing burst doesn't turn solid white.
function typingWave(t,hits,travel,decay=1){
  let glow=.012
  for(let i=hits.length-1;i>=Math.max(0,hits.length-3);i--){
    const age=(t-hits[i].t)*decay
    const offset=age-travel(hits[i])
    if(age<0||offset<-.09||offset>.62)continue
    const peak=offset<0?1+offset/.09:Math.exp(-Math.max(0,offset-.14)*6)
    glow=Math.max(glow,peak*(.67**(hits.length-1-i)))
  }
  return glow
}

// Hardware report order observed on the OMEN 16-am2xxx. X positions are
// normalized to the compact preview. The gaming cluster overlaps the left.
export const omenPoints=[[.19,.4],[.105,.76],[.54,.5],[.875,.5]]
export function omenZone(label,x){
  if(/^[QWERASDF]$/.test(label))return 0
  if(/^[12345TGBZXCV]$/.test(label)||['Tab','Caps','Esc','Win','Ctrl'].includes(label))return 1
  if(label==='Space'||['-','[',"'",';','/','.'].includes(label))return 2
  if(['=',']','Enter','Backspace','Fn','Del','↑','↓','←','→'].includes(label))return 3
  return x<.348?1:x<.79?2:3
}
export function omenSampler(id,t,hits,decay=1){
  if(id===typingRipple||id===colorRipple){
    // Gaming inset → surround → center → right. From center, spread
    // toward both sides and finish with the inset.
    return omenPoints.map((_,slot)=>typingWave(t,hits,h=>
      Math.abs(slot-(h.slot??omenZone('',h.x)))*.255,decay))
  }
  if(id===splitDuo||id===splitFlip){
    const flipped=id===splitFlip&&((hits.at(-1)?.seq??hits.length)&1)===1
    return omenVisualX.map(x=>{
      const right=x>=0.5
      return (right!==flipped)?0.38:0.83
    })
  }
  if(id===tapShift){
    const last=hits[hits.length-1]
    const age=last?Math.max(0,t-last.t):9
    const flash=age<0.4?Math.exp(-age*6)*0.22:0
    return omenPoints.map((_,slot)=>{
      const dist=last?Math.abs(slot-(last.slot??omenZone('',last.x))):0
      return clamp(0.75+flash*Math.max(0,1-dist*0.28))
    })
  }
  const projected=hits.map(h=>{
    const [x,y]=omenPoints[h.slot??omenZone('',h.x)]
    return {x,y,t:h.t}
  })
  const sequence=sequenceFrame(id,t,4)
  // Traverse the left region before the inset, then center and right.
  return omenPoints.map(([x,y],slot)=>field(id,x,y,t,projected,
    sequence?()=>sequence([.375,.125,.625,.875][slot]):null,decay))
}

// One fizz-rgb frame per layout, shared across all keys. Preserve the
// 14-column wave convention, but step directly between zones on small boards.
export function sequenceFrame(id,t,count){
  const animType=effects[id]?.[4]
  if(!animType)return null
  const size=count||14
  const width=Math.max(size,2)
  const keys=Array.from({length:width},()=>({r:255,g:255,b:255}))
  const scan=id===19
  let clock=t
  if(scan){
    const distance=width-1
    clock=(distance-Math.abs(distance-(t*width*.75)%(2*distance))+.01)/5
  }else if(animType==='marquee'||animType==='chase')clock=t*width/10
  const frame=computeFrameInto({keys,animType,animSpeed:.5},clock,new Map())
  return x=>{
    const index=Math.min(size-1,Math.floor(x*size))
    const value=(frame.get(index)?.r??0)/255
    return animType==='wave'?(value-.55)/.45:value
  }
}
export const clamp=v=>Math.max(0,Math.min(1,v))
export function zone(x,count){
  return (Math.min(count-1,Math.floor(x*count))+.5)/count
}
export function field(id,x,y,t,hits,sequence,decay=1){
  if(id===typingRipple||id===colorRipple)return typingWave(t,hits,h=>Math.hypot(x-h.x,.39*(y-h.y))*1.12,decay)
  if(id===splitDuo)return x<0.48?0.83:x>0.52?0.38:0.605
  if(id===splitFlip){
    const last=hits[hits.length-1]
    const flipped=((last?.seq??hits.length)&1)===1
    const base=(x<0.5)!==flipped?0.83:0.38
    const age=last?t-last.t:9
    const flash=age>=0&&age<0.4?Math.exp(-age*7)*0.17:0
    return clamp(base+flash)
  }
  if(id===tapShift){
    const last=hits[hits.length-1]
    const age=last?t-last.t:9
    const flash=age>=0&&age<0.45?Math.exp(-age*6)*0.24:0
    return clamp(0.75+flash)
  }
  const tau=Math.PI*2
  let phase=x*1.1+y*.14-t*.34
  let intensity=.16+.84*(.5+.5*Math.cos(tau*phase))**2
  if(sequence)intensity=sequence(x)
  if(reactive(id)) intensity=.045
  if(id===2) intensity=clamp(.08+y*.65+.21*Math.sin(x*28+t*6+y*3)+.12*Math.cos(x*71-t*4))
  if(id===3) intensity=.52+.42*Math.sin(x*9+Math.sin(t*1.6+y*3)*1.2+t)
  if(id===4) intensity=.09+.9*Math.pow(.5+.5*Math.cos(tau*t*.52),3)
  if(id===5) return 1
  for(const h of hits){
    const age=(t-h.t)*decay
    if(age<0||age>2)continue
    const dist=Math.hypot(x-h.x,(y-h.y)*.39)
    if(id>=6&&id<=13){
      const dx=x-h.x,dy=(y-h.y)*.39
      const r=age*.72
      const beam=(delta,width)=>Math.max(0,1-Math.abs(delta)/width)
      let light=0
      switch(id){
        case 6: light=crest(dist,r,.14,1.5); break
        case 7: {
          const reach=Math.hypot(Math.max(h.x,1-h.x),.39*Math.max(h.y,1-h.y))
          const radius=reach-r
          light=crest(dist,radius,.15,1.7)
          break
        }
        case 8:
          for(const delay of [0,.23,.46])
            if(r>=delay)light+=crest(dist,r-delay,.11,1.5)*(1-delay)
          break
        case 9: {
          const direction=h.x>.5?-1:1
          light=beam(dx*direction+dy-age*.95,.17)*(1-age/2)
          break
        }
        case 10: light=beam(Math.abs(dx)-Math.abs(dy)-r,.14)*(1-age/2); break
        case 11: light=crest(Math.abs(dx)+Math.abs(dy),r,.17,1.6)**2; break
        case 12: light=Math.exp(-dist*8-age*2.2); break
        case 13: light=beam(Math.abs(dx)-age, .19)*Math.exp(-Math.abs(dy)*9); break
      }
      intensity=Math.max(intensity,light)
      continue
    }
    const radius=id===1?age*.68:age*.45
    intensity+=Math.exp(-(((dist-radius)/.09)**2))*(1-age/2)*1.4
  }
  return clamp(intensity)
}

// --- Linear-RGB 2-Layer Compositor (shared by preview, OMEN, and OpenRGB) ---

export function srgbToLinear(byte){
  const u=clamp(byte/255)
  return u<=0.04045?u/12.92:((u+0.055)/1.055)**2.4
}

export function linearToSrgb(lin){
  const u=clamp(lin)
  const s=u<=0.0031308?12.92*u:1.055*(u**(1/2.4))-0.055
  return Math.round(clamp(s)*255)
}

export function mixLinearRgb(baseRgb,overlayRgb,amount,mode='screen'){
  const a=clamp(amount)
  if(a<=0.001)return [baseRgb[0],baseRgb[1],baseRgb[2]]
  const out=[0,0,0]
  for(let k=0;k<3;k++){
    const b=srgbToLinear(baseRgb[k])
    const o=srgbToLinear(overlayRgb[k])*a
    let r=b
    if(mode==='add'){
      // Soft-shoulder roll-off prevents rapid typing from clipping to flat white.
      r=1-Math.exp(-(b+o)*1.18)
    }else if(mode==='max'){
      r=Math.max(b,o)
    }else if(mode==='alpha'){
      r=b*(1-a)+o
    }else{
      // Default 'screen': luminous, naturally highlight-bounded.
      r=1-(1-b)*(1-o)
    }
    out[k]=linearToSrgb(r)
  }
  return out
}

export function normalizeCalibration(profile){
  const gains=profile?.gains,gamma=profile?.gamma
  if(!Array.isArray(gains)||gains.length!==3||
    !gains.every(v=>Number.isInteger(v)&&v>=0&&v<=125)||
    !Number.isFinite(gamma)||gamma<1||gamma>2.6)return null
  if(gamma===1&&gains.every(v=>v===100))return null
  return {gains:[...gains],gamma}
}

// Apply gamma to the ratios between channels. This keeps the brightest
// channel unchanged through fades and leaves grays neutral before gain.
export function applyOutputStage(rgb,brightness=1,order=[0,1,2],calibration=null){
  const scale=clamp(brightness)
  // Write channels in output order directly. Calibration belongs to the
  // source channel, even when a device swaps red and blue.
  const peak=calibration?Math.max(rgb[0],rgb[1],rgb[2]):0
  const out=[0,0,0]
  for(let i=0;i<3;i++){
    const channel=order[i]
    let value=rgb[channel]
    if(peak>0){
      const adjusted=peak*(value/peak)**calibration.gamma
      value=Math.min(255,adjusted*calibration.gains[channel]/100)
    }
    out[i]=Math.round(value*scale)
  }
  return out
}

export function normalizeOverlay(ov){
  if(!ov||!ov.enabled)return null
  const effect=overlayEffectIds.includes(ov.effect)?ov.effect:typingRipple
  const color=Array.isArray(ov.color)&&ov.color.length===3&&
    ov.color.every(v=>Number.isFinite(v)&&v>=0&&v<=255)
    ?ov.color.map(Math.round):[87,249,255]
  const strength=Number.isFinite(ov.strength)?clamp(ov.strength):0.85
  const decay=Number.isFinite(ov.decay)?Math.max(0.5,Math.min(2,ov.decay)):1
  const blend=blendModes.includes(ov.blend)?ov.blend:'screen'
  return {enabled:true,effect,color,strength,decay,blend}
}

export function normalizeAudio(au){
  if(!au||!au.enabled)return null
  const mode=audioModes.includes(au.mode)?au.mode:'beat-pulse'
  const color=Array.isArray(au.color)&&au.color.length===3&&
    au.color.every(v=>Number.isFinite(v)&&v>=0&&v<=255)
    ?au.color.map(Math.round):[255,36,88]
  const sensitivity=Number.isFinite(au.sensitivity)?Math.max(0.25,Math.min(2.5,au.sensitivity)):1.15
  const blend=blendModes.includes(au.blend)?au.blend:'screen'
  return {enabled:true,mode,color,sensitivity,blend}
}

// Snapshot the current levels and pulse age so Pause also freezes the audio layer.
export function audioFrame(state,now){
  if(!state)return null
  const age=state.beatAt>=0?Math.max(0,now-state.beatAt):Infinity
  return {...state,beatAge:age/1000,beatPulse:Math.exp(-age/240)}
}

function sampleAudioPixel(au,audioState,x,y,perKey){
  if(!au||!audioState)return null
  const s=au.sensitivity
  const level=clamp((audioState.level||0)*s)
  const bass=clamp((audioState.bass||0)*s)
  const pulse=clamp((audioState.beatPulse||0)*Math.min(1.35,0.65+s*0.5))
  const bands=Array.isArray(audioState.bands)&&audioState.bands.length===8?audioState.bands:null

  if(au.mode==='spectrum'){
    const idx=Math.min(7,Math.max(0,Math.floor(clamp(x)*8)))
    const val=clamp((bands?bands[idx]:level)*s)
    if(perKey){
      const height=1-clamp(y) // bottom row = 0, top row = 1
      const bar=val<=height?0:clamp((val-height)*4.5+0.25)
      const amt=clamp(bar*(0.75+pulse*0.25))
      return {color:au.color,amount:amt}
    }
    return {color:au.color,amount:clamp(val*0.92+pulse*0.18)}
  }

  if(au.mode==='bass-wave'){
    const age=audioState.beatAge
    let wave=0
    if(Number.isFinite(age)&&age>=0&&age<1.1){
      const dist=Math.hypot(x-0.5,(y-0.5)*0.45)
      const radius=age*0.95
      wave=crest(dist,radius,0.16,1.4)*Math.exp(-age*2.1)
    }
    const amt=clamp(Math.max(wave*Math.min(1.2,s),level*0.07+bass*0.07))
    return {color:au.color,amount:amt}
  }

  if(au.mode==='color-drop'){
    const idx=Math.abs(audioState.beatCount|0)%dropPalette.length
    const hue=dropPalette[idx]
    const dist=Math.abs(x-0.5)
    const amt=clamp(Math.max(pulse*(1-dist*0.28),bass*0.62+level*0.22))
    return {color:hue,amount:amt}
  }

  // Default 'beat-pulse': snappy bass drop + crisp white-hot peak on strong beats.
  const centerBias=1-Math.abs(x-0.5)*0.22
  const amt=clamp(Math.max(pulse*centerBias,bass*0.58+level*0.18))
  const hot=pulse>0.74?(pulse-0.74)/0.26:0
  const color=hot>0.01
    ?[
      Math.round(au.color[0]+(255-au.color[0])*hot*0.55),
      Math.round(au.color[1]+(255-au.color[1])*hot*0.55),
      Math.round(au.color[2]+(255-au.color[2])*hot*0.55)
    ]
    :au.color
  return {color,amount:amt}
}

// Left-to-right visual X for the 4 OMEN slots: [gaming-inset, left-surround, middle, right].
const omenVisualX=[0.28,0.08,0.58,0.88]

export function hexToRgb(hex){
  if(typeof hex!=='string'||!/^#[0-9a-f]{6}$/i.test(hex))return null
  return [
    parseInt(hex.slice(1,3),16),
    parseInt(hex.slice(3,5),16),
    parseInt(hex.slice(5,7),16)
  ]
}

function resolvePair(colors,palette){
  const a=hexToRgb(colors?.a)||palette?.[212]||[255,30,60]
  const b=hexToRgb(colors?.b)||palette?.[97]||[30,123,255]
  return [a,b]
}

function sampleSplitRgb(x,a,b,flipped,flash=0){
  const left=flipped?b:a
  const right=flipped?a:b
  let rgb=x<0.48?left:x>0.52?right:mixLinearRgb(left,right,0.5,'alpha')
  if(flash>0.005)rgb=mixLinearRgb(rgb,[255,255,255],clamp(flash*0.42),'screen')
  return rgb
}

function sampleTapShiftRgb(hitCount,t,hits,distFn){
  const n=tapPalette.length
  const idx=((hitCount%n)+n)%n
  const cur=tapPalette[idx]
  const last=hits[hits.length-1]
  if(!last)return cur
  const age=t-last.t
  if(age<0)return cur
  let rgb=cur
  if(hitCount>0&&age<0.14){
    const prev=tapPalette[(idx-1+n)%n]
    rgb=mixLinearRgb(prev,cur,clamp(age/0.14),'alpha')
  }
  if(age<0.42){
    const dist=distFn(last)
    const pulse=Math.exp(-age*6.5)*Math.max(0,1-dist*0.55)
    if(pulse>0.01)rgb=mixLinearRgb(rgb,[255,255,255],pulse*0.45,'screen')
  }
  return rgb
}

function sampleColorRippleRgb(t,hits,travelFn,decay=1){
  let rgb=[3,4,17]
  let peakAmt=0
  const start=Math.max(0,hits.length-6)
  for(let i=start;i<hits.length;i++){
    const h=hits[i]
    const age=(t-h.t)*decay
    const offset=age-travelFn(h)
    if(age<0||offset<-0.09||offset>0.62)continue
    const peak=offset<0?1+offset/0.09:Math.exp(-Math.max(0,offset-0.14)*6)
    const weight=clamp(peak*(0.78**(hits.length-1-i)))
    if(weight<=0.01)continue
    const seq=Number.isInteger(h.seq)&&h.seq>0?h.seq:(i+1)
    const col=tapPalette[(seq-1)%tapPalette.length]
    rgb=mixLinearRgb(rgb,col,weight,'screen')
    peakAmt=Math.max(peakAmt,weight)
  }
  return {rgb,amount:peakAmt}
}

function sampleTapShiftOverlay(t,hits,decay=1){
  const last=hits[hits.length-1]
  if(!last)return null
  const age=(t-last.t)*decay
  if(age<0||age>=1.35)return null
  const seq=Number.isInteger(last.seq)&&last.seq>0?last.seq:hits.length
  const color=tapPalette[((seq-1)%tapPalette.length+tapPalette.length)%tapPalette.length]
  // Hold full peak for >=0.26 scaled sec (>=130ms even at 2.0x decay, >1 OMEN frame), then fade cleanly to 0.
  const hold=0.26
  const amount=age<=hold?1:Math.pow(clamp(1-(age-hold)/(1.35-hold)),1.6)
  return amount>0.004?{color,amount}:null
}

export function sampleCompositeOmen({effect,palette,paintRgb,calibration,colors=null,hitCount,overlay,audio,brightness=1,order=[0,1,2]},t,hits,audioState=null){
  const ov=normalizeOverlay(overlay)
  const au=normalizeAudio(audio)
  const baseHits=ov?[]:hits
  const effectiveCount=Number.isInteger(hitCount)?hitCount:(hits.at(-1)?.seq??hits.length)
  const pair=effect===splitDuo||effect===splitFlip?resolvePair(colors,palette):null
  const baseVals=(effect===tapShift||effect===splitDuo||effect===splitFlip||effect===colorRipple)
    ?null
    :omenSampler(effect,t,baseHits)
  const overVals=ov&&ov.effect!==colorRipple&&ov.effect!==tapShift?omenSampler(ov.effect,t,hits,ov.decay):null
  const shiftOv=ov&&ov.effect===tapShift?sampleTapShiftOverlay(t,hits,ov.decay):null
  return omenPoints.map((_,slot)=>{
    if(paintRgb?.[slot])return applyOutputStage(paintRgb[slot],brightness,order,calibration)
    let rgb
    if(effect===splitDuo){
      rgb=sampleSplitRgb(omenVisualX[slot],pair[0],pair[1],false,0)
    }else if(effect===splitFlip){
      const last=baseHits[baseHits.length-1]
      const age=last?t-last.t:9
      const flash=age>=0&&age<0.35?Math.exp(-age*8):0
      rgb=sampleSplitRgb(omenVisualX[slot],pair[0],pair[1],(effectiveCount&1)===1,flash)
    }else if(effect===tapShift){
      rgb=sampleTapShiftRgb(effectiveCount,t,baseHits,h=>Math.abs(slot-(h.slot??omenZone('',h.x)))*0.42)
    }else if(effect===colorRipple){
      rgb=sampleColorRippleRgb(t,baseHits,h=>Math.abs(slot-(h.slot??omenZone('',h.x)))*0.255,1).rgb
    }else{
      rgb=palette[Math.round(clamp(baseVals[slot])*255)]
    }
    if(au&&audioState){
      const hit=sampleAudioPixel(au,audioState,omenVisualX[slot],0.5,false)
      if(hit&&hit.amount>0.001)rgb=mixLinearRgb(rgb,hit.color,hit.amount,au.blend)
    }
    if(ov){
      if(ov.effect===tapShift){
        if(shiftOv)rgb=mixLinearRgb(rgb,shiftOv.color,clamp(shiftOv.amount*ov.strength),ov.blend)
      }else if(ov.effect===colorRipple){
        const cr=sampleColorRippleRgb(t,hits,h=>Math.abs(slot-(h.slot??omenZone('',h.x)))*0.255,ov.decay)
        if(cr.amount>0.005)rgb=mixLinearRgb(rgb,cr.rgb,clamp(cr.amount*ov.strength),ov.blend)
      }else{
        const floor=ov.effect===typingRipple?0.015:0.05
        const raw=Math.max(0,(overVals[slot]-floor)/(1-floor))
        const amt=clamp(raw*ov.strength)
        rgb=mixLinearRgb(rgb,ov.color,amt,ov.blend)
      }
    }
    return applyOutputStage(rgb,brightness,order,calibration)
  })
}

export function sampleCompositePoints({effect,palette,outputPalette,paintRgb,calibration,colors=null,hitCount,overlay,audio,brightness=1,order=[0,1,2]},points,count,t,hits,audioState=null){
  const ov=normalizeOverlay(overlay)
  const au=normalizeAudio(audio)
  const baseSeq=sequenceFrame(effect,t,count)
  const baseHits=ov?[]:(count?hits.map(h=>({x:zone(h.x,count),y:.5,t:h.t,seq:h.seq})):hits)
  const overHits=ov?(count?hits.map(h=>({x:zone(h.x,count),y:.5,t:h.t,seq:h.seq})):hits):null
  const effectiveCount=Number.isInteger(hitCount)?hitCount:(hits.at(-1)?.seq??hits.length)
  const pair=effect===splitDuo||effect===splitFlip?resolvePair(colors,palette):null
  const floor=ov?(ov.effect===typingRipple?0.015:0.05):0
  const perKey=!count
  const shiftOv=ov&&ov.effect===tapShift?sampleTapShiftOverlay(t,overHits,ov.decay):null
  return points.map(([px,py],i)=>{
    if(paintRgb?.[i])return applyOutputStage(paintRgb[i],brightness,order,calibration)
    const sx=count?zone(px,count):px
    const sy=count?.5:py
    let rgb
    if(effect===splitDuo){
      rgb=sampleSplitRgb(sx,pair[0],pair[1],false,0)
    }else if(effect===splitFlip){
      const last=baseHits[baseHits.length-1]
      const age=last?t-last.t:9
      const flash=age>=0&&age<0.35?Math.exp(-age*8):0
      rgb=sampleSplitRgb(sx,pair[0],pair[1],(effectiveCount&1)===1,flash)
    }else if(effect===tapShift){
      rgb=sampleTapShiftRgb(effectiveCount,t,baseHits,h=>Math.hypot(sx-h.x,(sy-h.y)*0.39)*1.4)
    }else if(effect===colorRipple){
      rgb=sampleColorRippleRgb(t,baseHits,h=>Math.hypot(sx-h.x,(sy-h.y)*0.39)*1.12,1).rgb
    }else{
      const bv=field(effect,sx,sy,t,baseHits,baseSeq)
      const index=Math.round(clamp(bv)*255)
      if(outputPalette)return outputPalette[index]
      rgb=palette[index]
    }
    if(au&&audioState){
      const hit=sampleAudioPixel(au,audioState,sx,sy,perKey)
      if(hit&&hit.amount>0.001)rgb=mixLinearRgb(rgb,hit.color,hit.amount,au.blend)
    }
    if(ov){
      if(ov.effect===tapShift){
        if(shiftOv)rgb=mixLinearRgb(rgb,shiftOv.color,clamp(shiftOv.amount*ov.strength),ov.blend)
      }else if(ov.effect===colorRipple){
        const cr=sampleColorRippleRgb(t,overHits,h=>Math.hypot(sx-h.x,(sy-h.y)*0.39)*1.12,ov.decay)
        if(cr.amount>0.005)rgb=mixLinearRgb(rgb,cr.rgb,clamp(cr.amount*ov.strength),ov.blend)
      }else{
        const oval=field(ov.effect,sx,sy,t,overHits,null,ov.decay)
        const amt=clamp(Math.max(0,(oval-floor)/(1-floor))*ov.strength)
        rgb=mixLinearRgb(rgb,ov.color,amt,ov.blend)
      }
    }
    return applyOutputStage(rgb,brightness,order,calibration)
  })
}

export function sampleVideo(data,w,h,transform,x,y,span){
  const rgb=[0,0,0]
  const nx=Math.max(3,Math.round(span*45)),ny=span>.09?6:3
  for(let a=0;a<nx;a++)for(let b=0;b<ny;b++){
    const [u,v]=transform.transform(clamp(x+((a+.5)/nx-.5)*span),clamp(y+((b+.5)/ny-.5)*(ny===6?1:.13)))
    const i=4*(Math.min(w-1,Math.floor(clamp(u)*w))+w*Math.min(h-1,Math.floor(clamp(v)*h)))
    for(let k=0;k<3;k++) rgb[k]+=data[i+k]**2
  }
  return rgb.map(c=>Math.sqrt(c/(nx*ny)))
}
