// Exercise the desktop controls without touching a real device or tray setting.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {omenPoints} from '../public/engine.js'

const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  const errors=[],messages=[]
  page.on('pageerror',e=>errors.push(e.message))
  const device={id:'mock',name:'OMEN',native:true,live:true,layout:'omen',points:omenPoints,canCheckZones:true}
  const session={device,state:'streaming',persistInTray:false}
  let socket
  await page.route('**/health',r=>r.fulfill({json:{appMode:true,session}}))
  await page.routeWebSocket('**/live',ws=>{
    socket=ws
    ws.onMessage(data=>messages.push(JSON.parse(data)))
  })
  // A dedicated studio has a single history entry. A regular test tab with a
  // previous page may refuse window.close(), which we also exercise below.
  await page.evaluate(()=>location.replace('http://127.0.0.1:5174'))
  await page.waitForURL('http://127.0.0.1:5174/')
  const tray=page.locator('#runInTray')
  await tray.waitFor()
  await page.waitForFunction(()=>document.querySelector('#atmosphere').width>300)
  const visibility=hidden=>page.evaluate(hidden=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden})
    document.dispatchEvent(new Event('visibilitychange'))
  },hidden)
  await visibility(true)
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('#effects canvas, #atmosphere')].every(c=>!c.width&&!c.height)))
  await visibility(false)
  await page.waitForFunction(()=>document.querySelector('#atmosphere').width>300)
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('#effects canvas')].every(c=>c.width&&c.height)))
  for(const width of [320,390,860,1320]){
    await page.setViewportSize({width,height:900})
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),'overflow at '+width)
  }
  await page.getByText('Check zones',{exact:true}).click()
  assert.ok(await tray.isHidden())
  await page.getByText('Resume effect',{exact:true}).click()
  await tray.click()
  await page.waitForSelector('#runInTray:disabled')
  await page.waitForSelector('#runInTray:enabled')
  assert.match(await page.textContent('#handoffText'),/not confirmed/)
  assert.ok(messages.some(m=>m.type==='persist'&&m.enabled))
  const sendStatus=data=>socket.send(JSON.stringify({type:'status',...session,...data}))
  await tray.click()
  sendStatus({persistInTray:false})
  await page.waitForTimeout(120)
  assert.ok(!page.isClosed())
  // Simulate a browser that ignores the request, then retry with Edge.
  await page.evaluate(()=>{window.originalClose=window.close;window.close=()=>{}})
  sendStatus({persistInTray:true})
  await page.waitForFunction(()=>document.querySelector('#handoffText').textContent.includes('Tray mode is on'))
  assert.ok(await page.isChecked('#persistTray'))
  await page.evaluate(()=>{window.close=window.originalClose})
  await tray.click()
  const closed=page.waitForEvent('close')
  sendStatus({persistInTray:true})
  await closed
  assert.ok(!messages.some(m=>m.type==='stop'))
  assert.deepEqual(errors,[])
  console.log('Tray confirmation, window close and canvas cleanup passed')
}finally{await browser.close()}
