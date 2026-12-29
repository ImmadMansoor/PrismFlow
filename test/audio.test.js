import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {parseAudioLine, startAudioCapture} from '../audio.js'
import {sampleCompositeOmen, sampleCompositePoints} from '../public/engine.js'
import {createSessionManager} from '../playback.js'
import {makeOmen} from '../omen.js'

const darkPalette = Array.from({length: 256}, () => [8, 12, 28])

test('parseAudioLine validates telemetry format and extracts 8 spectrum bands', () => {
  const sample = parseAudioLine('a 0.642 0.810 0.420 0.190 1 0.850,0.750,0.500,0.400,0.350,0.220,0.180,0.110')
  assert.deepEqual(sample, {
    level: 0.642,
    bass: 0.81,
    mid: 0.42,
    high: 0.19,
    beat: true,
    bands: [0.85, 0.75, 0.5, 0.4, 0.35, 0.22, 0.18, 0.11]
  })
  assert.equal(parseAudioLine('ready'), null)
  assert.equal(parseAudioLine('a 0.5 0.2'), null)
  assert.equal(parseAudioLine('a 0.5 0.2 0.1 0.1 0 0.1,0.2'), null)
})

test('all 4 audio-reactive modes modulate OMEN 4-zone and per-key output', () => {
  const quiet = {level: 0, bass: 0, mid: 0, high: 0, bands: [0,0,0,0,0,0,0,0], beatPulse: 0, beatCount: 0, beatAge: 99}
  const loud = {
    level: 0.82, bass: 0.92, mid: 0.55, high: 0.25,
    bands: [0.95, 0.85, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05],
    beatPulse: 0.95, beatCount: 1, beatAge: 0.15
  }

  // 1. beat-pulse flashes bright on bass drops
  const bpQuiet = sampleCompositeOmen({
    effect: 5, palette: darkPalette,
    audio: {enabled: true, mode: 'beat-pulse', color: [255, 30, 80], sensitivity: 1.2, blend: 'screen'}
  }, 0, [], quiet)
  const bpLoud = sampleCompositeOmen({
    effect: 5, palette: darkPalette,
    audio: {enabled: true, mode: 'beat-pulse', color: [255, 30, 80], sensitivity: 1.2, blend: 'screen'}
  }, 0, [], loud)
  assert.ok(bpLoud[2][0] > bpQuiet[2][0] + 150)

  // 2. spectrum lights bass-heavy left zones brighter than treble-light right zone
  const spec = sampleCompositeOmen({
    effect: 5, palette: darkPalette,
    audio: {enabled: true, mode: 'spectrum', color: [60, 220, 255], sensitivity: 1.0, blend: 'screen'}
  }, 0, [], loud)
  assert.ok(spec[1][2] > spec[3][2] + 40) // slot 1 = left surround (bass), slot 3 = right (treble)

  // 3. bass-wave creates an expanding spatial ring on per-key layouts
  const perKeyPts = [[0.5, 0.5], [0.64, 0.5], [0.98, 0.5]]
  const wave = sampleCompositePoints({
    effect: 5, palette: darkPalette,
    audio: {enabled: true, mode: 'bass-wave', color: [50, 255, 220], sensitivity: 1.2, blend: 'screen'}
  }, perKeyPts, 0, 0, [], loud)
  assert.ok(wave[1][1] > wave[2][1] + 50) // ring crest at radius ~0.14 is brighter than far edge

  // 4. color-drop changes dominant hue when beatCount increments
  const drop0 = sampleCompositeOmen({
    effect: 5, palette: darkPalette,
    audio: {enabled: true, mode: 'color-drop', color: [255, 30, 80], sensitivity: 1.2, blend: 'screen'}
  }, 0, [], {...loud, beatCount: 0})
  const drop2 = sampleCompositeOmen({
    effect: 5, palette: darkPalette,
    audio: {enabled: true, mode: 'color-drop', color: [255, 30, 80], sensitivity: 1.2, blend: 'screen'}
  }, 0, [], {...loud, beatCount: 2})
  assert.ok(drop0[2][0] > drop0[2][2]) // crimson beat 0
  assert.ok(drop2[2][2] > drop2[2][0]) // icy cyan beat 2
})

test('session manager audio hub shares one capture and stops cleanly on unsubscribe/stop', async () => {
  let starts = 0, stops = 0, emitSample = null
  const profile = {usagePage: 89, usage: 1, vendorId: 1121, productId: 3, path: 'abc#HID_DEVICE_SYSTEM_VHF#audio'}
  const omen = makeOmen({
    devices: () => [profile],
    HID: class {
      getFeatureReport(){ const a = Buffer.alloc(51); a[0] = 1; a[1] = 4; a[15] = 1; return a }
      sendFeatureReport(b){ return b.length }
      close(){}
    }
  })
  const dev = omen.scan()
  const mgr = createSessionManager({
    omen,
    spawnWorker: () => {
      const w = new EventEmitter()
      w.postMessage = msg => {
        if(msg?.type === 'stop') setImmediate(() => w.emit('message', {type: 'released', ok: true, fallbackApplied: false}))
        else if(msg?.type === 'frame') setImmediate(() => w.emit('message', {type: 'ready'}))
      }
      setImmediate(() => w.emit('message', {type: 'ready'}))
      return w
    },
    startAudio: (onSample, ready) => {
      starts++
      emitSample = onSample
      setImmediate(ready)
      return () => { stops++ }
    }
  })

  const ws = new EventEmitter()
  ws.readyState = 1
  ws.sent = []
  ws.send = d => ws.sent.push(JSON.parse(d))
  ws.ping = () => {}
  ws.close = () => { ws.readyState = 3; ws.emit('close') }
  ws.terminate = ws.close

  mgr.attachClient(ws)
  ws.emit('message', JSON.stringify({type: 'attach'}))
  ws.emit('message', JSON.stringify({type: 'audio-sub', enabled: true}))
  await new Promise(r => setImmediate(r))
  assert.equal(starts, 1)
  assert.equal(stops, 0)

  emitSample({level: 0.7, bass: 0.9, mid: 0.4, high: 0.2, beat: true, bands: [0.9,0.8,0.5,0.4,0.3,0.2,0.1,0.1]})
  const audioMsg = ws.sent.find(m => m.type === 'audio')
  assert.ok(audioMsg)
  assert.equal(audioMsg.beat, true)
  assert.equal(audioMsg.beatCount, 1)

  ws.emit('message', JSON.stringify({type: 'audio-sub', enabled: false}))
  assert.equal(stops, 1)
  assert.ok(dev.id)
  ws.close()
})

test('compiled AudioBeat.exe starts via WASAPI loopback and shuts down cleanly', {skip: process.platform !== 'win32'}, async () => {
  let samples = 0
  let stop
  await new Promise((resolve, reject) => {
    stop = startAudioCapture(
      () => {
        samples++
        if(samples >= 2) resolve()
      },
      () => {},
      () => reject(Error('AudioBeat helper failed'))
    )
  })
  assert.ok(samples >= 2)
  stop()
})
