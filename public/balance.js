import {normalizeCalibration} from './engine.js'

const neutral={gains:[100,100,100],gamma:1}
// A starting point for cool whites and washed-out mixed colors, not a measured profile.
export const warmVivid={gains:[100,96,88],gamma:2.2}

export function balanceKey(device){
  // Scan IDs change on every reconnect. Use the stable model and controller profile.
  return 'prismflow.rgb.v1:'+JSON.stringify([device.driver,device.name,device.layout,device.points.length])
}

export function balanceEditor(){
  const $=id=>document.getElementById(id)
  const dialog=$('balanceDialog'),button=$('balance'),compare=$('balanceCompare')
  const sliders=['gainR','gainG','gainB','colorGamma'].map($)
  let saved=null,draft=null,original=false,key=null

  function connect(device,sessionProfile){
    if(dialog.open)cancel()
    button.hidden=!device
    key=device?balanceKey(device):null
    saved=null
    if(device){
      try{saved=normalizeCalibration(JSON.parse(localStorage.getItem(key)))}catch{}
      if(sessionProfile!==undefined)saved=normalizeCalibration(sessionProfile)
      $('balanceDevice').textContent=device.name
    }
    badge()
  }
  function badge(){
    $('templateCalibration').hidden=!saved
    button.classList.toggle('calibrated',Boolean(saved))
    button.title=saved?'RGB calibration active · '+saved.gains.join(' / ')+'% · Gamma '+saved.gamma.toFixed(2):'Adjust keyboard color output'
  }
  function render(){
    const values=[...draft.gains,Math.round(draft.gamma*100)]
    sliders.forEach((s,i)=>{
      s.value=values[i]
      s.style.setProperty('--fill',100*(s.value-s.min)/(s.max-s.min)+'%')
      const value=i===3?draft.gamma.toFixed(2):values[i]+'%'
      $(s.id+'Value').value=value
      s.setAttribute('aria-valuetext',value)
    })
    compare.setAttribute('aria-pressed',String(original))
    compare.textContent=original?'Show adjusted':'Show original'
    $('balanceSave').disabled=original
    $('balanceNote').textContent=original?'Showing the original output with calibration off.':
      'Changes are live. Save to remember them for this keyboard model.'
  }
  function set(profile){
    original=false
    draft=profile??neutral
    render()
  }
  function cancel(){
    draft=null
    original=false
    dialog.close()
  }
  button.onclick=()=>{
    set(saved)
    dialog.showModal()
  }
  dialog.oncancel=e=>{e.preventDefault();cancel()}
  $('balanceClose').onclick=$('balanceCancel').onclick=cancel
  $('balanceReset').onclick=()=>set(neutral)
  $('balanceVivid').onclick=()=>set(warmVivid)
  compare.onclick=()=>{original=!original;render()}
  for(const s of sliders)s.oninput=()=>set({
    gains:sliders.slice(0,3).map(el=>Number(el.value)),gamma:Number(sliders[3].value)/100
  })
  $('balanceSave').onclick=()=>{
    const profile=normalizeCalibration(draft)
    try{
      if(profile)localStorage.setItem(key,JSON.stringify(profile))
      else localStorage.removeItem(key)
    }catch{
      $('balanceNote').textContent='Could not save to local storage. The adjustment is temporary.'
      return
    }
    saved=profile
    badge()
    cancel()
  }
  return {
    connect,
    cancel,
    get current(){return dialog.open?(original?null:normalizeCalibration(draft)):saved}
  }
}
