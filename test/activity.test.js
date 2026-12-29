import test from 'node:test'
import assert from 'node:assert/strict'
import {activity} from '../activity.js'

test('compiled KeyboardActivity helper starts quickly and shuts down cleanly',{skip:process.platform!=='win32'},async()=>{
  const started=performance.now()
  let failed=false
  let stop
  await new Promise((resolve,reject)=>{
    stop=activity(()=>{},resolve,()=>{failed=true;reject(Error('activity helper failed'))})
  })
  const elapsed=performance.now()-started
  assert.equal(failed,false)
  assert.ok(elapsed<2500,`Expected fast startup, got ${Math.round(elapsed)}ms`)
  stop()
})
