import {target,zoneNames,template,templates,paintPixels} from './board.js'

import {selectionTools} from './selection.js'
import {solidSnapshot,templateLibrary} from './library.js'

const $=id=>document.getElementById(id)
const swatches=[
  ['White','#ffffff'],['Red','#ff1939'],['Orange','#ff912e'],['Yellow','#ffdb45'],
  ['Green','#43ed91'],['Cyan','#23edff'],['Blue','#176aff'],['Violet','#9045ff'],
  ['Pink','#ff52ad'],['Off','#000000']
]

export function paintEditor(keys,onChange){
  const toggle=$('editColors'),panel=$('paintPanel'),picker=$('paintCustom'),hex=$('paintHex')
  const buttonText=toggle.querySelector('span')
  let layout,device,colors={},targets=[],available=new Set(),selected=new Set(),history=[]
  let active=false,solid=false,paint=null,pixels=null,revision=0
  const drafts=new Map()
  let activeTemplate=null,savedName=null
  const library=templateLibrary({
    snapshot:()=>solidSnapshot(new Set(targets),colors,$('first').value),
    apply:stored=>update(Object.fromEntries([...available].map(id=>[id,stored[id]]))),
    refresh:()=>{identify();render();onChange()}
  })
  const tools=selectionTools(keys,{
    enabled:()=>active,
    read:()=>selected,
    change:next=>{
      if(same(next,selected))return
      selected=next
      renderSelection()
    },
    pick:()=>{if(!picker.disabled)picker.click()}
  })
  const choices=templates.map(style=>{
    const button=document.createElement('button')
    button.id=style.id
    const sample=document.createElement('span')
    sample.className='paint-sample'
    sample.setAttribute('aria-hidden','true')
    button.append(sample,style.name)
    $('paintTemplates').append(button)
    const choice={style,button,sample,colors:null}
    button.onclick=()=>update({...choice.colors})
    return choice
  })
  function configureTemplates(){
    const hasPad=keys.some(k=>k.pad&&k.row>0&&available.has(k.target))
    for(const choice of choices){
      const {style,button,sample}=choice
      const full=template(layout,style)
      choice.colors=Object.fromEntries([...available].map(id=>[id,full[id]]))
      button.disabled=available.size<=1||(style.padOnly&&layout==='0'&&!hasPad)
      button.title=button.disabled&&style.padOnly&&!hasPad?'No mapped numpad keys':style.name
      const stops=layout==='0'?[style.left,style.gaming,style.middle,style.right,style.pad]:
        layout==='omen'?[full.z1,full.z0,full.z2,full.z3]:Object.values(full)
      sample.replaceChildren(...stops.map(color=>{
        const stripe=document.createElement('span')
        stripe.style.backgroundColor=color
        return stripe
      }))
    }
  }
  const selectedKeys=()=>keys.filter(k=>selected.has(k.target))
  const groups={
    all:()=>true,pad:k=>k.pad&&k.row>0,wasd:k=>/^[WASD]$/.test(k.label),
    gaming:k=>k.slot===0,left:k=>k.slot===1,middle:k=>k.slot===2
  }
  const groupKeys=group=>keys.filter(k=>available.has(k.target)&&groups[group](k))
  const ids=items=>new Set(items.map(k=>k.target))
  const same=(a,b)=>a.size===b.size&&[...a].every(id=>b.has(id))
  function reveal(key){
    const desk=$('keyboard').parentElement
    if(!key||desk.scrollWidth<=desk.clientWidth)return
    const rect=key.b.getBoundingClientRect(),bounds=desk.getBoundingClientRect()
    if(rect.left<bounds.left||rect.right>bounds.right){
      desk.scrollLeft+=rect.left-bounds.left-(bounds.width-rect.width)/2
    }
  }
  function chooseGroup(group){
    const members=groupKeys(group)
    tools.select(ids(members))
    reveal(group==='pad'?members.at(-1):members[0])
  }

  function setColor(value){
    picker.value=value
    hex.value=value.toUpperCase()
  }
  function render(){
    const count=Object.keys(colors).length
    buttonText.textContent=active?'Done':count?'Key colors · '+count:'Key colors'
    toggle.classList.toggle('painted',count>0)
    panel.hidden=!active&&(!solid||!available.size)
    $('myTemplates').hidden=!solid||!available.size
    $('createTemplate').hidden=active
    $('paintTemplates').hidden=available.size<=1
    $('keyTools').hidden=!active
    $('oneColor').hidden=!solid
    $('oneColor').setAttribute('aria-pressed',String(!count))
    $('templateLabel').textContent=solid?'Solid templates':'Templates'
    const perKey=layout==='0'
    for(const choice of choices)choice.button.setAttribute('aria-pressed',String(choice===activeTemplate))
    $('paintMapping').textContent=layout==='1'?'Single-zone lighting':perKey&&device?
      (device.approximate?'Estimated key positions · ':'')+available.size+' mapped keys':
      layout==='omen'?'OMEN · 4 shared zones':perKey?'Per-key RGB':layout+' shared zones'
    $('templateNote').hidden=active||!solid||available.size<=1
    $('templateNote').textContent=layout==='omen'?'QWER and ASDF share one color. The numpad shares its color with Enter, Backspace and the arrow keys.':
      perKey?'Pad templates color the 17 numpad keys. Use Key colors to customize individual keys.':
      'Pad templates color the rightmost zone. Keys in a zone change together.'
    renderSelection()
  }
  function renderSelection(){
    if(!active)return
    const perKey=layout==='0'
    const picked=selectedKeys()
    const isPad=same(selected,ids(groupKeys('pad')))
    $('selectNone').disabled=!selected.size
    const name=selected.size===0?'Select a key':
      selected.size===1?(perKey?(picked[0].pad?'Num ':'')+picked[0].label:
        layout==='omen'?zoneNames[Number([...selected][0].slice(1))]:'Zone '+(Number([...selected][0].slice(1))+1)):
      perKey&&isPad?'Numpad':selected.size+(perKey?' keys':' zones')
    $('paintTarget').textContent=name
    $('paintNote').textContent=!available.size?'This device reports no key positions. Use the effect controls.':
      layout==='1'?'One shared light controls the entire keyboard.':
      layout==='omen'&&selected.has('z3')?'The numpad shares its color with Enter, Backspace and the arrow keys.':
      !perKey?'Each highlighted zone changes together.':
      'Circle key centers with Lasso. Shift-click to toggle keys.'
    const current=new Set([...selected].map(id=>colors[id]))
    const color=current.size===1?[...current][0]:null
    if(color&&document.activeElement!==hex)setColor(color)
    for(const k of keys){
      const chosen=selected.has(k.target)
      k.b.classList.toggle('chosen',chosen)
      k.b.classList.toggle('fixed',Boolean(colors[k.target]))
      k.b.setAttribute('aria-pressed',String(chosen))
    }
    for(const btn of $('paintGroups').children){
      const kind=btn.dataset.group
      btn.hidden=(kind==='wasd'&&!perKey)||(['left','gaming','middle'].includes(kind)&&!perKey&&layout!=='omen')
      const group=ids(groupKeys(kind))
      btn.disabled=!group.size
      btn.setAttribute('aria-pressed',String(group.size>0&&same(group,selected)))
    }
    for(const btn of $('paintPalette').children){
      btn.disabled=!selected.size
      btn.setAttribute('aria-pressed',String(color===btn.dataset.color))
    }
    picker.disabled=hex.disabled=!selected.size
    $('paintClear').disabled=!paint
    $('paintErase').disabled=![...selected].some(id=>colors[id])
    $('paintUndo').disabled=!history.length
  }
  function identify(){
    savedName=library.match(colors,available)
    activeTemplate=available.size>1&&!savedName?choices.find(choice=>!choice.button.disabled&&
      [...available].every(id=>colors[id]?.toLowerCase()===choice.colors[id])):null
  }
  function update(next,record=true){
    if(record){
      if(JSON.stringify(colors)===JSON.stringify(next))return
      history.push(colors)
      if(history.length>50)history.shift()
    }
    colors=next
    const count=Object.keys(colors).length
    paint=count?{layout,colors}:null
    identify()
    pixels=paintPixels(paint,layout==='omen'?['z0','z1','z2','z3']:targets)
    revision++
    render()
    onChange()
  }
  function apply(color,record=true){
    if(!selected.size)return
    const next={...colors}
    for(const id of selected){
      if(color)next[id]=color.toLowerCase()
      else delete next[id]
    }
    if(color)setColor(color)
    update(next,record)
  }
  function configure(nextLayout,connected=null,initial){
    tools.cancel()
    tools.reset()
    if(layout&&layout!==nextLayout)drafts.set(layout,colors)
    const next=initial??(nextLayout===layout?colors:drafts.get(nextLayout)??{})
    layout=nextLayout
    device=connected
    const mapped=layout==='0'&&device?new Set(device.keyMap||[]):null
    targets=keys.map(k=>k.target=target(k,layout))
    available=new Set(targets.filter(id=>!mapped||mapped.has(id)))
    configureTemplates()
    library.load(layout,new Set(targets))
    history=[]
    selected=ids(groupKeys('pad'))
    if(!selected.size&&available.size)selected.add([...available][0])
    update(Object.fromEntries(Object.entries(next).filter(([id])=>available.has(id))),false)
    syncButtons()
    if(active)reveal(selectedKeys().at(-1))
  }
  function syncButtons(){
    const first=selectedKeys()[0]||keys.find(k=>available.has(k.target))
    for(const k of keys){
      const enabled=available.has(k.target)
      k.b.disabled=active&&!enabled
      k.b.tabIndex=active&&k===first?0:-1
      k.b.title=active?(!enabled?'No mapped light':layout==='omen'?zoneNames[k.slot]:
        layout==='0'?k.code:'Zone '+(Number(k.target.slice(1))+1)):''
      if(!active){
        k.b.classList.remove('fixed','chosen')
        k.b.removeAttribute('aria-pressed')
      }
    }
  }
  function open(on){
    tools.cancel()
    tools.reset()
    active=on
    document.body.classList.toggle('painting',on)
    toggle.setAttribute('aria-expanded',String(on))
    syncButtons()
    render()
    if(on)reveal(selectedKeys().at(-1))
  }
  new ResizeObserver(()=>{
    if(active)reveal(selectedKeys().at(-1))
  }).observe($('keyboard').parentElement)
  toggle.onclick=()=>open(!active)
  $('createTemplate').onclick=()=>open(true)
  $('selectNone').onclick=()=>{selected=new Set();renderSelection()}
  for(const btn of $('paintGroups').children)btn.onclick=()=>chooseGroup(btn.dataset.group)
  for(const [name,value] of swatches){
    const b=document.createElement('button')
    b.dataset.color=value
    b.title=name
    b.setAttribute('aria-label',name)
    b.style.setProperty('--paint',value)
    b.onclick=()=>apply(value)
    $('paintPalette').append(b)
  }
  let picking=false
  picker.oninput=()=>{apply(picker.value,!picking);picking=true}
  picker.onchange=picker.onblur=()=>{picking=false}
  hex.onfocus=()=>hex.select()
  hex.oninput=()=>{
    if(/^#?[0-9a-f]{6}$/i.test(hex.value))apply('#'+hex.value.replace(/^#/,''))
  }
  hex.onchange=()=>{
    const value=hex.value.trim().replace(/^#/,'')
    if(/^[0-9a-f]{6}$/i.test(value))apply('#'+value)
    else setColor(picker.value)
  }
  hex.onkeydown=e=>{if(e.key==='Enter')hex.blur()}
  $('paintUndo').onclick=()=>{if(history.length)update(history.pop(),false)}
  $('paintErase').onclick=()=>apply(null)
  $('oneColor').onclick=$('paintClear').onclick=()=>update({})
  function choose(key,add=false){
    if(!available.has(key.target))return
    tools.select([key.target],add)
    reveal(key)
  }
  // Use one Tab stop for the board. Arrows move focus, Space selects.
  $('keyboard').onkeydown=e=>{
    if(!active||!e.key.startsWith('Arrow'))return
    const key=keys.find(k=>k.b===e.target)
    if(!key)return
    e.preventDefault()
    const vertical=e.key==='ArrowUp'||e.key==='ArrowDown'
    const direction=e.key==='ArrowUp'||e.key==='ArrowLeft'?-1:1
    let best=null,score=Infinity
    for(const k of keys){
      if(k.b.disabled)continue
      const dx=(k.x-key.x)*19.3,dy=(k.y-key.y)*6
      if((vertical?dy:dx)*direction<=.1)continue
      const d=vertical?dy*dy+dx*dx*2:dx*dx+dy*dy*8
      if(d<score){best=k;score=d}
    }
    if(best){key.b.tabIndex=-1;best.b.tabIndex=0;best.b.focus()}
  }

  return {
    configure,open,choose,cancelSelection:tools.cancel,
    showSolid(on){
      if(solid===on)return
      solid=on
      render()
    },
    clear(){update({})},
    get active(){return active},
    get value(){return paint},
    get pixels(){return pixels},
    get revision(){return revision},
    get full(){return Boolean(paint&&Object.keys(colors).length===available.size)},
    get title(){
      if(!this.full)return null
      return (solid&&savedName)||activeTemplate?.style.name||'Custom colors'
    },
    reset(){history=[];update({},false)}
  }
}
