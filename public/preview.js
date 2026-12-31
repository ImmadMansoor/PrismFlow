// Each pixel of the keycap is a fixed shade mixed with the LED color.
// Draw that shade once with the LED's share left transparent. On each frame
// we need only flat color rectangles and a single composite per bank.
export function keyPreview(keyboard,keys){
  let dirty=true,active=false,ratio=0
  const banks=['mainKeys','numpad'].map((id,i)=>{
    const el=document.getElementById(id)
    const canvas=document.createElement('canvas')
    canvas.setAttribute('aria-hidden','true')
    canvas.className='key-light'
    el.append(canvas)
    const mask=document.createElement('canvas')
    for(const layer of [mask,canvas])layer.addEventListener('contextrestored',()=>{dirty=true})
    return {el,canvas,keys:keys.filter(k=>Boolean(k.pad)===(i===1)),mask}
  })
  const observer=new ResizeObserver(()=>{dirty=true})
  for(const bank of banks)observer.observe(bank.el)
  document.fonts.addEventListener('loadingdone',()=>{dirty=true})
  const useButtons=matchMedia('(forced-colors: active), (max-width: 260px)')
  // Match .key in style.css. Use device-pixel coordinates to keep the border
  // and text sharp at fractional Windows scaling.
  function build(bank){
    bank.repaint=true
    const {el,canvas,mask}=bank
    const bounds=el.getBoundingClientRect()
    const px=n=>Math.round(n*ratio)
    const left=px(bounds.left),top=px(bounds.top)
    const unit=keyboard.getBoundingClientRect().width*ratio/100
    canvas.width=mask.width=px(bounds.right)-left
    canvas.height=mask.height=px(bounds.bottom)-top+Math.ceil(unit*.12)
    canvas.style.height=canvas.height/ratio+'px'
    const ctx=mask.getContext('2d')
    const style=getComputedStyle(bank.keys[0].b)
    const border=px(parseFloat(style.borderTopWidth))
    ctx.fillStyle='#090c16'
    ctx.fillRect(0,0,mask.width,mask.height)
    ctx.font=style.fontWeight+' '+parseFloat(style.fontSize)*ratio+'px '+style.fontFamily
    ctx.letterSpacing=(parseFloat(style.letterSpacing)||0)*ratio+'px'
    ctx.textAlign='center'
    const m=ctx.measureText('M')
    const baseline=(m.fontBoundingBoxAscent-m.fontBoundingBoxDescent)/2
    for(const key of bank.keys){
      const rect=key.b.getBoundingClientRect()
      const x=px(rect.left)-left,y=px(rect.top)-top,w=px(rect.right)-left-x,h=px(rect.bottom)-top-y
      key.block=[x,y,w,h+Math.round(.48*unit)]
      function layer(d,inset,base,mix){
        ctx.beginPath()
        ctx.roundRect(x+inset,y+Math.round(d*unit)+inset,w-inset*2,h-inset*2,Math.max(0,.62*unit-inset))
        ctx.globalCompositeOperation='destination-out'
        ctx.fillStyle=base
        ctx.fill()
        ctx.globalCompositeOperation='lighter'
        ctx.globalAlpha=1-mix
        ctx.fill()
        ctx.globalAlpha=1
        ctx.globalCompositeOperation='source-over'
      }
      layer(.48,0,'#35394d',.78)
      layer(.32,0,'#0b0d18',.23)
      layer(0,0,'#35394d',.78)
      layer(0,border,'#151927',.11)
      const cap=ctx.createLinearGradient(0,y+border,0,y+h-border)
      const u=Math.min(1,unit/Math.max(1,h-2*border))
      cap.addColorStop(.13*u,'#ffffff30')
      cap.addColorStop(.15*u,'#ffffff18')
      cap.addColorStop(.38,'#ffffff00')
      cap.addColorStop(.38,'#06081500')
      cap.addColorStop(.85,'#06081547')
      cap.addColorStop(1-.24*u,'#33354414')
      cap.addColorStop(1-.18*u,'#ffffff0a')
      cap.addColorStop(1-.16*u,'#050917aa')
      ctx.fillStyle=cap
      ctx.fill()
      if(['KeyF','KeyJ','Space'].includes(key.code)){
        ctx.fillStyle='#ffffff40'
        ctx.fillRect(x+.38*w,y+.88*h-.07*unit-border,.24*w,.16*unit)
        ctx.fillStyle='#090a13aa'
        ctx.fillRect(x+.38*w,y+.88*h-.16*unit-border,.24*w,.16*unit)
      }
      const label=[key.label,x+w/2,Math.round(y+h/2+baseline)]
      ctx.fillStyle='#fff'
      ctx.globalCompositeOperation='destination-out'
      ctx.fillText(...label)
      ctx.globalCompositeOperation='lighter'
      ctx.globalAlpha=.45
      ctx.fillText(...label)
      ctx.globalAlpha=1
      ctx.globalCompositeOperation='source-over'
    }
  }
  function release(){
    for(const {canvas,mask} of banks)canvas.width=mask.width=0
    dirty=true
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)release()})
  return function draw(animate){
    const fast=animate&&!document.hidden&&!useButtons.matches&&document.fonts.status==='loaded'&&
      !keyboard.matches(':hover,:focus-within')&&typeof globalThis.CanvasRenderingContext2D?.prototype.roundRect==='function'
    if(active!==fast){
      active=fast
      keyboard.classList.toggle('lit',fast)
    }
    // Keep native buttons for selection, hover, keyboard focus and static lighting.
    if(!fast){
      for(const key of keys){
        if(key.domColor===key.lastColor)continue
        key.b.style.setProperty('--c',key.lastColor)
        key.domColor=key.lastColor
      }
      if(!animate&&!dirty)release()
      return
    }
    if(ratio!==devicePixelRatio||dirty){
      ratio=devicePixelRatio
      for(const bank of banks)build(bank)
      dirty=false
    }
    for(const bank of banks){
      const {canvas,mask,keys}=bank
      if(!bank.repaint&&!keys.some(k=>k.lastColor!==k.rendered))continue
      bank.repaint=false
      const ctx=canvas.getContext('2d',{alpha:false})
      for(const key of keys){
        key.rendered=key.lastColor
        ctx.fillStyle=key.lastColor
        ctx.fillRect(...key.block)
      }
      ctx.drawImage(mask,0,0)
    }
  }
}
