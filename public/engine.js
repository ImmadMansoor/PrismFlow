export const effects=[
  ['Tidal wave','waves','#20e3fa','#8662ff'],
  ['Ripple','radio','#37ffbf','#2487fd'],
  ['Embers','flame','#ffca58','#fb3659'],
  ['Aurora','orbit','#a8ff73','#03c8ba'],
  ['Heartbeat','activity','#ffc1fb','#eb30ad'],
  ['Solid','sun','#c2a1ff','#9677ff']
]
export const clamp=v=>Math.max(0,Math.min(1,v))
export function zone(x,count){
  return (Math.min(count-1,Math.floor(x*count))+.5)/count
}
export function field(id,x,y,t,hits){
  const tau=Math.PI*2
  let phase=x*1.1+y*.14-t*.34
  let intensity=.16+.84*(.5+.5*Math.cos(tau*phase))**2
  if(id===1) intensity=.045
  if(id===2) intensity=clamp(.08+y*.65+.21*Math.sin(x*28+t*6+y*3)+.12*Math.cos(x*71-t*4))
  if(id===3) intensity=.52+.42*Math.sin(x*9+Math.sin(t*1.6+y*3)*1.2+t)
  if(id===4) intensity=.09+.9*Math.pow(.5+.5*Math.cos(tau*t*.52),3)
  if(id===5) return 1
  for(const h of hits){
    const age=t-h.t
    if(age<0||age>2)continue
    const dist=Math.hypot(x-h.x,(y-h.y)*.39)
    const radius=id===1?age*.68:age*.45
    intensity+=Math.exp(-(((dist-radius)/.09)**2))*(1-age/2)*1.4
  }
  return clamp(intensity)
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
