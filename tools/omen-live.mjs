// Explicit hardware test. Never part of automated npm test.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const page=await browser.newPage()
  page.setDefaultTimeout(10000)
  let frames=0,failed=0
  page.on('response',r=>{
    if(r.url().endsWith('/frame'))r.ok()?frames++:failed++
  })
  await page.goto('http://127.0.0.1:5173/')
  await page.click('#connect')
  await page.locator('#list button').filter({hasText:'HP OMEN'}).click()
  assert.equal(await page.inputValue('#layout'),'omen')
  await page.waitForTimeout(3300)
  console.log('Tidal wave',frames)
  const first=frames
  await page.getByText('Outward ripple',{exact:true}).first().click()
  for(const key of ['a','f','j','m']){
    await page.keyboard.press(key)
    await page.waitForTimeout(860)
  }
  const stop=page.waitForResponse(r=>r.url().endsWith('/stop'))
  await page.click('#connect')
  assert.ok((await stop).ok())
  console.log('Ripple frames',frames-first,'failed',failed)
  assert.ok(first>0&&frames>first&&failed===0)
}finally{await browser.close()}

