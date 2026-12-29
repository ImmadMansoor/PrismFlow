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
  ['Typing ripple','radio','#38f5ff','#6041ff']
]
export const typingRipple=20
export const reactive=id=>id===1||(id>=6&&id<=13)||id===typingRipple
export const overlayEffectIds=[typingRipple,6,7,8,12,9]
export const blendModes=['screen','add','max','alpha']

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
  if(id===typingRipple){
    // Gaming inset → surround → center → right. From center, spread
    // toward both sides and finish with the inset.
    return omenPoints.map((_,slot)=>typingWave(t,hits,h=>
      Math.abs(slot-(h.slot??omenZone('',h.x)))*.255,decay))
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
  if(id===typingRipple)return typingWave(t,hits,h=>Math.hypot(x-h.x,.39*(y-h.y))*1.12,decay)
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

export function applyOutputStage(rgb,brightness=1,order=[0,1,2]){
  const scale=clamp(brightness)
  const scaled=[Math.round(rgb[0]*scale),Math.round(rgb[1]*scale),Math.round(rgb[2]*scale)]
  return [scaled[order[0]],scaled[order[1]],scaled[order[2]]]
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

export function sampleCompositeOmen({effect,palette,overlay,brightness=1,order=[0,1,2]},t,hits){
  const ov=normalizeOverlay(overlay)
  const baseVals=omenSampler(effect,t,ov?[]:hits)
  const overVals=ov?omenSampler(ov.effect,t,hits,ov.decay):null
  return baseVals.map((v,slot)=>{
    let rgb=palette[Math.round(clamp(v)*255)]
    if(ov){
      const floor=ov.effect===typingRipple?0.015:0.05
      const raw=Math.max(0,(overVals[slot]-floor)/(1-floor))
      const amt=clamp(raw*ov.strength)
      rgb=mixLinearRgb(rgb,ov.color,amt,ov.blend)
    }
    return applyOutputStage(rgb,brightness,order)
  })
}

export function sampleCompositePoints({effect,palette,overlay,brightness=1,order=[0,1,2]},points,count,t,hits){
  const ov=normalizeOverlay(overlay)
  const baseSeq=sequenceFrame(effect,t,count)
  const baseHits=ov?[]:(count?hits.map(h=>({x:zone(h.x,count),y:.5,t:h.t})):hits)
  const overHits=ov?(count?hits.map(h=>({x:zone(h.x,count),y:.5,t:h.t})):hits):null
  const floor=ov?(ov.effect===typingRipple?0.015:0.05):0
  return points.map(([px,py])=>{
    const sx=count?zone(px,count):px
    const sy=count?.5:py
    const bv=field(effect,sx,sy,t,baseHits,baseSeq)
    let rgb=palette[Math.round(clamp(bv)*255)]
    if(ov){
      const oval=field(ov.effect,sx,sy,t,overHits,null,ov.decay)
      const amt=clamp(Math.max(0,(oval-floor)/(1-floor))*ov.strength)
      rgb=mixLinearRgb(rgb,ov.color,amt,ov.blend)
    }
    return applyOutputStage(rgb,brightness,order)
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
