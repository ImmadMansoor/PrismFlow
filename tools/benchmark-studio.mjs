// Run with PrismFlow.exe --studio open and disconnected. Use a clean test
// window instead of driving the user's browser or touching saved profiles.
import {chromium} from 'playwright-core'
import {execFile,fork} from 'node:child_process'
import {once} from 'node:events'
import {models} from './driver-fixtures.mjs'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'

const virtual=process.argv.includes('--virtual')
const desktop='http://127.0.0.1:5174'
const url=virtual?'http://127.0.0.1:5175':desktop
const live=process.argv.includes('--live-omen')
if(live&&virtual)throw Error('Choose one benchmark mode')
const session=async()=> (await fetch(url+'/session')).json()
const health=await (await fetch(desktop+'/health')).json()
if(!health.appMode||!['idle','released'].includes(health.session.state))throw Error('Open the desktop Studio without a connected keyboard first.')
const profile=await mkdtemp(join(tmpdir(),'prismflow-benchmark-'))
const args=process.argv.includes('--studio-gpu')?[]:[
  '--disable-gpu','--disable-features=SpareRendererForSitePerProcess','--js-flags=--optimize-for-size'
]
let ctx,service
try{
  if(virtual){
    service=fork(new URL('./virtual-devices.mjs',import.meta.url),[],{execArgv:['--optimize-for-size'],windowsHide:true})
    const [signal]=await Promise.race([once(service,'message'),once(service,'exit')])
    if(signal!=='ready')throw Error('Virtual service failed to start')
  }
  ctx=await chromium.launchPersistentContext(profile,{channel:'msedge',headless:false,viewport:{width:1320,height:860},args})
  const page=ctx.pages()[0]
  const errors=[]
  page.on('pageerror',e=>errors.push(e))
  page.setDefaultTimeout(12000)
  if(live){
    // Read the user's corrections without letting the test profile replace them.
    const corrections=await readFile(join(process.env.LOCALAPPDATA,'PrismFlow','keyboard-colors.json'),'utf8')
      .then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return {};throw e})
    await page.addInitScript(values=>{
      for(const [key,value] of Object.entries(values)){
        if(key.startsWith('prismflow.rgb.v1:')||key==='order')
          localStorage.setItem(key==='order'?'omenRGB':key,JSON.stringify(value))
      }
    },corrections)
    await page.route('**/desktop/colors',r=>r.fulfill({json:{ok:true}}))
  }else if(virtual){
    // A single zone may repeat a color for several frames. Count the preview
    // samples in the isolated page, including those that need no DOM changes.
    await page.addInitScript(()=>{window.updates=[]})
    await page.route('**/app.js',async route=>{
      const response=await route.fetch()
      const source=await response.text()
      const marker='const hpColors='
      if(!source.includes(marker))throw Error('Update the preview sample marker')
      await route.fulfill({response,body:source.replace(marker,'window.updates.push(performance.now());'+marker)})
    })
  }else{
    await page.route('**/health',r=>r.fulfill({json:{appMode:true,session:{state:'idle'}}}))
    await page.routeWebSocket('**/live',ws=>ws.close())
  }
  await page.goto(url)
  await page.waitForSelector('.key')
  if(!virtual)await page.evaluate(()=>{
    window.updates=[]
    new MutationObserver(()=>window.updates.push(performance.now())).observe(document.querySelector('#keyboard'),
      {attributes:true,subtree:true,attributeFilter:['data-rgb']})
  })
  async function measure(name,seconds,continuous=true){
    await page.evaluate(()=>{window.updates=[]})
    const start=performance.now()
    const {stdout}=await promisify(execFile)('pwsh.exe',['-NoProfile','-Command',
      '& ./tools/Measure-Desktop.ps1 '+(virtual?'-Virtual ':'')+'-Seconds '+seconds+' -StudioProfile $env:PRISM_BENCH_PROFILE | ConvertTo-Json -Compress'],
      {windowsHide:true,env:{...process.env,PRISM_BENCH_PROFILE:profile}})
    const stats=JSON.parse(stdout)
    const updates=await page.evaluate(()=>window.updates)
    const validState=live||virtual?stats.State==='streaming'&&stats.FramesSent>0:['idle','released'].includes(stats.State)
    if(!stats.Processes.includes('msedge')||updates.length<2||!validState)throw Error('Invalid sample. Check visibility and desktop session.')
    const gaps=updates.slice(1).map((t,i)=>t-updates[i]).sort((a,b)=>a-b)
    const keyboardUpdatesPerSec=Math.round(1000*updates.length/(performance.now()-start))
    if(continuous&&keyboardUpdatesPerSec<18)throw Error('Preview slowed to '+keyboardUpdatesPerSec+' updates/s. Check for throttling or a performance regression.')
    const p95UpdateGapMs=Math.round(gaps[Math.ceil(gaps.length*.95)-1])
    if(virtual)console.log(name,stats.PrivateAverageMB,stats.PrivatePeakMB,stats.CpuPercentOfSystem,stats.FramesPerSecond,keyboardUpdatesPerSec,p95UpdateGapMs)
    else console.log(name,{...stats,keyboardUpdatesPerSec,p95UpdateGapMs})
  }
  await page.waitForTimeout(2400)
  if(virtual){
    console.log('model avgMB peakMB cpu% writes/s preview/s p95ms')
    for(const name of [...models.map(d=>d.name),'openrgb-120']){
      const filter=process.argv.find(arg=>arg.startsWith('--model='))
      if(filter&&!name.startsWith(filter.slice(8)))continue
      await page.click('#connect')
      const suffix=name==='openrgb-120'?' (120 LEDs)':''
      await page.getByRole('button',{name:'Stream to '+name+suffix,exact:true}).click()
      await page.mouse.move(0,0)
      await page.waitForFunction(()=>Number(document.getElementById('info').dataset.frames)>0)
      if((await session()).device?.name!==name)throw Error('Unexpected virtual keyboard')
      await measure(name,5)
      await page.click('#connect')
      await page.waitForSelector('#handoff:not(.warn)')
      if((await session()).state!=='released')throw Error('Release failed for '+name)
    }
  }else if(live){
    await page.click('#connect')
    await page.locator('#list button').filter({hasText:'HP OMEN · 4 zones'}).click()
    await page.waitForFunction(()=>Number(document.getElementById('info').dataset.frames)>0)
    const connected=await session()
    if(connected.device?.driver!=='hp-omen'||connected.persistInTray)throw Error('Unexpected device or tray setting')
    console.log(connected.device.name,connected.effect?.calibration)
    for(const name of ['Tidal wave','Aurora']){
      await page.locator('#effects button').getByText(name,{exact:true}).click()
      await page.mouse.move(0,0)
      await page.waitForTimeout(2000)
      const active=await session()
      if(active.device?.id!==connected.device.id||!active.playing||active.effect?.effect!==(name==='Aurora'?3:0))
        throw Error('Lighting session changed')
      await measure(name,14)
    }
    await page.click('#connect')
    await page.waitForSelector('#handoff:not(.warn)')
    const stopped=await session()
    if(stopped.state!=='released'||!stopped.lastRelease?.ok)throw Error('Release not confirmed')
    console.log('HP OMEN released')
  }else{
    await measure('Four zones',9)
    await page.selectOption('#layout','0')
    await page.locator('#expand').click()
    await page.waitForTimeout(900)
    await measure('Expanded per-key',8)
    await page.locator('#expand').click()
    const buttons=await page.locator('#effects button').all()
    async function cycle(){
      for(let i=0;i<2;i++)for(const button of buttons){
        await button.click()
        await page.waitForTimeout(220)
      }
    }
    await Promise.all([measure('Switching effects',15,false),cycle()])
  }
  if(errors.length)throw errors[0]
}finally{
  if(service?.connected)service.disconnect()
  await ctx?.close()
  await rm(profile,{recursive:true,force:true,maxRetries:3})
}
