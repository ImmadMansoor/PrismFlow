// Explicit hardware test. Never part of automated npm test.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const page=await browser.newPage()
  page.setDefaultTimeout(12000)
  let frames=0,errors=[]
  const connection=page.waitForEvent('websocket')
  page.on('pageerror',e=>errors.push(e.message))
  page.on('websocket',ws=>{
    ws.on('framereceived',({payload})=>{
      if(payload.startsWith('frames:'))frames=Number(payload.slice(7))
    })
  })
  await page.goto('http://127.0.0.1:5174/')
  await page.click('#connect')
  await page.locator('#list button').filter({hasText:'HP OMEN'}).click()
  assert.equal(await page.inputValue('#layout'),'omen')
  await page.waitForFunction(()=>Number(document.getElementById('info').dataset.frames)>=1)
  assert.equal(await page.isChecked('#typing'),false)
  const session=await page.context().newCDPSession(page)
  const first=frames
  await session.send('Page.setWebLifecycleState',{state:'frozen'})
  await page.waitForTimeout(3200)
  await session.send('Page.setWebLifecycleState',{state:'active'})
  await page.waitForTimeout(200)
  console.log('Frame counter before / after frozen tab',first,frames)
  assert.ok(frames>=first+8)
  await page.getByText('Outward ripple',{exact:true}).first().click()
  const before=frames
  for(const key of ['a','g','j','Enter']){
    await page.keyboard.press(key)
    await page.waitForTimeout(720)
  }
  assert.ok(frames>before)
  console.log('Ripple counter',frames)
  await page.click('#play')
  assert.equal(await page.textContent('#mode'),'Paused')
  await page.check('#typing')
  await page.waitForFunction(()=>document.getElementById('scopeToggle').dataset.state==='on')
  console.log('Listener registered while playback paused')
  const closed=(await connection).waitForEvent('close',{timeout:5000})
  await page.click('#connect')
  await page.waitForSelector('#handoff:not(.warn)')
  await closed
  assert.equal(await page.isChecked('#typing'),false)
  await page.click('#connect')
  await page.waitForSelector('#list button')
  assert.deepEqual(errors,[])
  console.log('Closed cleanly')
}finally{await browser.close()}

