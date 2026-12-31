import {templates,validPaint} from './board.js'

const sameName=(a,b)=>a.toLowerCase()===b.toLowerCase()
const builtIn=name=>templates.some(t=>sameName(t.name,name))
const validName=name=>typeof name==='string'&&name.trim()&&name.length<=32&&!builtIn(name)

// Store uncalibrated targets. Fill untouched keys with the Solid base, even if
// another layout or base color is selected when the template is used later.
export function solidSnapshot(targets,colors,base){
  return Object.fromEntries([...targets].map(id=>[id,(colors[id]??base).toLowerCase()]))
}

export function readTemplates(raw,layout,targets){
  if(raw===null)return []
  const entries=JSON.parse(raw)
  if(!Array.isArray(entries)||!entries.every(t=>validName(t?.name)&&validPaint({layout,colors:t.colors})&&
    [...targets].every(id=>Object.hasOwn(t.colors,id))))throw Error('Invalid template library')
  return entries
}

export function templateLibrary({snapshot,apply,refresh}){
  const $=id=>document.getElementById(id)
  const dialog=$('templateDialog'),field=$('templateName'),submit=$('templateSubmit')
  const list=$('savedTemplates'),notice=$('libraryNote'),error=$('templateError')
  let layout,key,targets,entries=[],buttons=[],original=null,pending=null,action,raw
  function load(nextLayout,ids){
    if(dialog.open)dialog.close()
    layout=nextLayout
    targets=ids
    key='prismflow.templates.v1.'+layout
    notice.textContent=''
    try{
      raw=localStorage.getItem(key)
      entries=readTemplates(raw,layout,targets)
      $('saveTemplate').disabled=false
    }catch{
      entries=[]
      $('saveTemplate').disabled=true
      notice.textContent='Could not read local templates. Use Save preset to keep a file copy.'
    }
    draw()
  }
  function draw(){
    list.replaceChildren()
    list.hidden=!entries.length
    buttons=entries.map(entry=>{
      const card=document.createElement('div')
      const button=document.createElement('button'),more=document.createElement('button')
      const sample=document.createElement('span'),label=document.createElement('span')
      sample.className='paint-sample'
      sample.setAttribute('aria-hidden','true')
      const swatches=layout==='omen'?['z1','z0','z2','z3'].map(id=>entry.colors[id]):
        [...new Set(Object.values(entry.colors))].slice(0,8)
      for(const color of swatches){
        const stripe=document.createElement('span')
        stripe.style.backgroundColor=color
        sample.append(stripe)
      }
      label.textContent=entry.name
      button.title=entry.name
      button.append(sample,label)
      button.onclick=()=>{notice.textContent='';apply(entry.colors)}
      more.textContent='•••'
      more.setAttribute('aria-label','Manage '+entry.name)
      more.title='Rename or delete'
      more.onclick=()=>open(entry)
      card.append(button,more)
      list.append(card)
      return button
    })
  }
  function open(entry=null){
    original=entry
    pending=entry?null:snapshot()
    action=entry?'rename':'save'
    $('templateDialogTitle').textContent=entry?'Manage template':'Save template'
    $('templateInfo').textContent=entry?'Rename this saved template or remove it from this layout.':
      'Saved on this device for '+$('layout').selectedOptions[0].textContent+'. Unpainted keys use your current solid color.'
    $('templateDelete').hidden=!entry
    $('templateField').hidden=false
    submit.textContent=entry?'Rename':'Save'
    submit.classList.remove('danger')
    field.value=entry?.name??''
    error.textContent=''
    dialog.showModal()
    field.focus()
    field.select()
  }
  $('saveTemplate').onclick=()=>open()
  $('templateCancel').onclick=()=>dialog.close()
  $('templateDelete').onclick=()=>{
    action='delete'
    $('templateDialogTitle').textContent='Delete template?'
    $('templateInfo').textContent='Remove “'+original.name+'” from My templates? This cannot be undone.'
    $('templateDelete').hidden=$('templateField').hidden=true
    submit.textContent='Delete'
    submit.classList.add('danger')
    error.textContent=''
    $('templateCancel').focus()
  }
  field.oninput=()=>{
    error.textContent=''
    if(action==='replace'){action='save';submit.textContent='Save'}
  }
  $('templateForm').onsubmit=e=>{
    e.preventDefault()
    const name=field.value.trim()
    if(action!=='delete'&&!validName(name)){
      error.textContent=builtIn(name)?'That name belongs to a built-in template.':'Enter a name of up to 32 characters.'
      return
    }
    const duplicate=entries.find(t=>sameName(t.name,name)&&t!==original)
    if(duplicate&&action==='rename'){error.textContent='That name is already in use.';return}
    if(duplicate&&action==='save'){
      action='replace'
      error.textContent='That template already exists. Replace its colors or choose a new name.'
      submit.textContent='Replace'
      return
    }
    const next=entries.filter(t=>t!==original&&(action!=='replace'||t!==duplicate))
    if(action!=='delete')next.unshift({name,colors:pending??original.colors})
    try{
      if(localStorage.getItem(key)!==raw){
        error.textContent='Templates changed in another window. Close this dialog and try again.'
        return
      }
      const data=JSON.stringify(next)
      localStorage.setItem(key,data)
      raw=data
    }catch{
      error.textContent='Local storage is unavailable or full. Use Save preset to export a file.'
      return
    }
    dialog.close()
    entries=next
    draw()
    notice.textContent=action==='delete'?'Template deleted.':action==='rename'?'Template renamed.':'Template saved.'
    if(pending)apply(pending)
    refresh()
  }
  window.addEventListener('storage',e=>{
    if((e.key===key||e.key===null)&&key&&!dialog.open){load(layout,targets);refresh()}
  })
  dialog.onclose=()=>{
    try{if(localStorage.getItem(key)!==raw){load(layout,targets);refresh()}}catch{}
  }
  function match(colors,available){
    const index=available.size?entries.findIndex(t=>[...available].every(id=>t.colors[id]===colors[id]?.toLowerCase())):-1
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)))
    return entries[index]?.name
  }
  return {load,match}
}
