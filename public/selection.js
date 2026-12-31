// Geometry uses CSS pixels relative to the keyboard, even when the desk scrolls.
export function insideLoop(x,y,path){
  let inside=false
  for(let i=0,j=path.length-1;i<path.length;j=i++){
    const a=path[i],b=path[j]
    if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside
  }
  return inside
}

// A fast drag may cross several keys between pointer events.
function crosses(a,b,rect){
  let start=0,end=1
  for(const [from,to,min,max] of [[a.x,b.x,rect.left,rect.right],[a.y,b.y,rect.top,rect.bottom]]){
    if(from===to){
      if(from<min||from>max)return false
      continue
    }
    const p=(min-from)/(to-from),q=(max-from)/(to-from)
    start=Math.max(start,Math.min(p,q))
    end=Math.min(end,Math.max(p,q))
    if(start>end)return false
  }
  return true
}

export function regionTargets(tool,rects,path){
  const a=path[0],b=path.at(-1)
  const result=new Set()
  for(const r of rects){
    const x=(r.left+r.right)/2,y=(r.top+r.bottom)/2
    const hit=tool==='lasso'?insideLoop(x,y,path):
      tool==='box'?r.right>=Math.min(a.x,b.x)&&r.left<=Math.max(a.x,b.x)&&r.bottom>=Math.min(a.y,b.y)&&r.top<=Math.max(a.y,b.y):
      crosses(a,b,r)
    if(hit)result.add(r.id)
  }
  return result
}

export function combineSelection(previous,region,mode){
  const result=mode==='replace'?new Set():new Set(previous)
  for(const id of region){
    if(mode==='subtract'||(mode==='toggle'&&previous.has(id)))result.delete(id)
    else result.add(id)
  }
  return result
}

export function selectionTools(keys,{enabled,read,change,pick}){
  const board=document.getElementById('keyboard'),outline=document.getElementById('selectionOutline')
  let tool='brush',mode='replace',drag=null
  function setOption(group,value){
    for(const b of document.getElementById(group).children)b.setAttribute('aria-pressed',String(b.value===value))
  }
  function reset(){
    tool='brush'
    mode='replace'
    board.dataset.tool=tool
    setOption('selectionTool',tool)
    setOption('selectionMode',mode)
  }
  for(const b of document.getElementById('selectionTool').children)b.onclick=()=>{
    tool=b.value
    board.dataset.tool=tool
    setOption('selectionTool',tool)
  }
  for(const b of document.getElementById('selectionMode').children)b.onclick=()=>{
    mode=b.value
    setOption('selectionMode',mode)
  }
  function select(ids,modifier=false){
    change(combineSelection(read(),ids,modifier?'toggle':mode))
  }
  function point(e){
    const r=board.getBoundingClientRect()
    return {x:e.clientX-r.left,y:e.clientY-r.top}
  }
  function stop(cancel=false){
    if(!drag)return false
    const old=drag
    drag=null
    outline.removeAttribute('d')
    if(old.capture.hasPointerCapture(old.id))old.capture.releasePointerCapture(old.id)
    if(cancel)change(old.before)
    return true
  }
  board.onpointerdown=e=>{
    if(!enabled()||!e.isPrimary||e.button!==0||drag)return
    const capture=e.target.closest('.key')||board
    const start=keys.find(k=>k.b===capture)
    if(start?.b.disabled)return
    const bounds=board.getBoundingClientRect()
    const rects=keys.filter(k=>!k.b.disabled).map(k=>{
      const r=k.b.getBoundingClientRect()
      return {id:k.target,left:r.left-bounds.left,right:r.right-bounds.left,
        top:r.top-bounds.top,bottom:r.bottom-bounds.top}
    })
    const before=read(),region=new Set(start?[start.target]:[])
    const operation=e.altKey?'subtract':e.shiftKey||e.ctrlKey||e.metaKey?'toggle':mode
    drag={id:e.pointerId,capture,rects,before,region,operation,tool,path:[point(e)],moved:false}
    capture.setPointerCapture(e.pointerId)
    outline.classList.toggle('subtract',operation==='subtract')
    change(combineSelection(before,region,operation))
  }
  function move(e){
    const d=drag
    if(!d||e.pointerId!==d.id)return
    const a=d.path[0],last=d.path.at(-1),b=point(e)
    if(Math.hypot(b.x-last.x,b.y-last.y)<(d.moved?1:4))return
    d.moved=true
    if(d.tool==='brush'){
      for(const id of regionTargets('brush',d.rects,[last,b]))d.region.add(id)
      d.path=[b]
    }else if(d.tool==='box'){
      d.region=regionTargets('box',d.rects,[a,b])
      outline.setAttribute('d','M'+a.x+' '+a.y+' H'+b.x+' V'+b.y+' H'+a.x+' Z')
    }else{
      d.path.push(b)
      d.region=regionTargets('lasso',d.rects,d.path)
      outline.setAttribute('d','M'+d.path.map(p=>p.x+' '+p.y).join(' L')+' Z')
    }
    change(combineSelection(d.before,d.region,d.operation))
  }
  board.onpointermove=move
  board.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return
    move(e)
    stop()
  }
  board.onpointercancel=board.onlostpointercapture=e=>{if(e.pointerId===drag?.id)stop(true)}
  window.addEventListener('blur',()=>stop(true))
  board.ondblclick=e=>{
    if(!enabled()||mode!=='replace'||e.altKey||e.shiftKey||e.ctrlKey||e.metaKey)return
    if(e.target.closest('.key:enabled'))pick()
  }
  reset()
  return {select,reset,cancel:()=>stop(true)}
}
