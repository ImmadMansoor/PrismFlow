import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {
  matchesLenovo4Zone,
  matchesLenovoSpectrumCandidate,
  buildLenovo4ZoneReport,
  buildSpectrumAuroraStartStop,
  buildSpectrumAuroraBitmap,
  probeLenovoSpectrum,
  scanLenovo,
  openLenovo4Zone,
  openLenovoSpectrum
} from '../drivers/lenovo.js'
import {
  matchesAsusAura,
  buildAsusDirectSingle,
  buildAsusDirect4Zone,
  buildAsusDirectPerKeyPackets,
  ASUS_PERKEY_LED_COUNT,
  scanAsusAura,
  openAsusAura
} from '../drivers/asus.js'
import {
  matchesMsiMysticLight,
  matchesMsiSteelSeries3Zone,
  matchesMsiPerKey,
  buildMsiMysticPacket,
  buildMsiSteelSeriesColor,
  buildMsiPerKeyRegionPacket,
  buildMsiPerKeyRefreshPacket,
  msiPerKeyEntries,
  scanMsi,
  openMsiMysticLight,
  openMsiSteelSeries3Zone,
  openMsiPerKey
} from '../drivers/msi.js'
import {
  matchesAlienwareV4,
  matchesAlienwareV5,
  buildAlienwareV4Control,
  buildAlienwareV4SetOneColor,
  buildAlienwareV5ColorPackets,
  scanAlienware,
  openAlienwareV4,
  openAlienwareV5
} from '../drivers/alienware.js'
import {
  matchesIte8291,
  buildIte8291UserMode,
  buildIte8291RowBuffer,
  ITE8291_LEDS,
  scanIte8291,
  openIte8291
} from '../drivers/ite8291.js'
import {
  matchesRazerBlade,
  buildRazerStaticReport,
  scanRazerBlade,
  openRazerBlade
} from '../drivers/razer.js'
import {
  matchesAcerEne,
  matchesAcerPh16,
  buildAcerEneStaticReport,
  buildPh16Packet,
  buildPh16FrameChunks,
  scanAcer,
  openAcerEne,
  openAcerPh16
} from '../drivers/acer.js'
import {
  matchesGenericLampArray,
  parseLampArrayAttributes,
  buildLampMultiUpdateReports,
  scanGenericLampArray,
  openGenericLampArray
} from '../drivers/lamparray.js'
import {makeNativeRegistry, openNativeDriver} from '../drivers/registry.js'
import {createSessionManager} from '../playback.js'

test('Lenovo Legion 5 Pro / LOQ 4-zone matcher and 33-byte HID report', () => {
  assert.equal(matchesLenovo4Zone({vendorId: 0x048d, productId: 0xc975, usagePage: 0xff89, usage: 0x00cc}), true)
  assert.equal(matchesLenovo4Zone({vendorId: 0x048d, productId: 0xc9a5, usagePage: 0xff89, usage: 0x00cc}), true)
  // Standard keyboard collection on the same chip must be ignored.
  assert.equal(matchesLenovo4Zone({vendorId: 0x048d, productId: 0xc975, usagePage: 0x01, usage: 0x06}), false)
  assert.equal(matchesLenovo4Zone({vendorId: 0x0461, productId: 0x0003, usagePage: 0x59, usage: 0x01}), false)

  const pkt = buildLenovo4ZoneReport([[255, 0, 10], [0, 200, 20], [30, 40, 250], [100, 110, 120]])
  assert.equal(pkt.length, 33)
  assert.deepEqual([...pkt.subarray(0, 17)], [
    0xcc, 0x16, 0x01, 0x01, 0x02,
    255, 0, 10,
    0, 200, 20,
    30, 40, 250,
    100, 110, 120
  ])
  const dark = buildLenovo4ZoneReport([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]])
  assert.equal(dark[4], 0x00)

  const writes = []
  const hid = {
    devices: () => [{vendorId: 0x048d, productId: 0xc975, usagePage: 0xff89, usage: 0x00cc, path: 'lenovo-l5p'}],
    HID: class {
      sendFeatureReport(bytes){ writes.push(bytes); return bytes.length }
      close(){ writes.push('closed') }
    }
  }
  const found = scanLenovo(hid)
  assert.equal(found.length, 1)
  assert.equal(found[0].driver, 'lenovo-4zone')
  assert.match(found[0].name, /Legion 5 \/ 5 Pro/)
  const drv = openLenovo4Zone(found[0].path, hid)
  drv.send([[10, 20, 30], [40, 50, 60], [70, 80, 90], [100, 110, 120]])
  const rel = drv.close({fallbackColor: [5, 15, 25]})
  assert.deepEqual(rel, {released: true, fallbackApplied: true, error: null})
  assert.equal(writes.length, 4) // scan close + send + fallback + close
  assert.deepEqual(writes[2].slice(5, 8), [5, 15, 25])
})

test('Lenovo Spectrum per-key RGB probes keymap and streams Aurora bitmaps', () => {
  assert.equal(matchesLenovoSpectrumCandidate({vendorId: 0x048d, productId: 0xc985, usagePage: 0xff89, usage: 0x0007}), true)
  assert.equal(matchesLenovoSpectrumCandidate({vendorId: 0x048d, productId: 0xc985, usagePage: 0x01, usage: 0x06}), false)

  const startPkt = buildSpectrumAuroraStartStop(true, 2)
  assert.equal(startPkt.length, 960)
  assert.deepEqual([...startPkt.subarray(0, 6)], [0x07, 0xd0, 0xc0, 0x03, 0x01, 0x02])

  const bmp = buildSpectrumAuroraBitmap([0x0001, 0x0015], [[10, 20, 30], [40, 50, 60]], [0x0201])
  assert.equal(bmp.length, 960)
  assert.deepEqual([...bmp.subarray(0, 4)], [0x07, 0xa1, 0xc0, 0x03])
  assert.equal(bmp.readUInt16LE(4), 0x0001)
  assert.deepEqual([...bmp.subarray(6, 9)], [10, 20, 30])
  assert.equal(bmp.readUInt16LE(9), 0x0015)
  assert.deepEqual([...bmp.subarray(11, 14)], [40, 50, 60])
  // Secondary chassis key uses average R, B, G per LenovoLegionToolkit.
  assert.equal(bmp.readUInt16LE(14), 0x0201)
  assert.deepEqual([...bmp.subarray(16, 19)], [25, 45, 35])

  const sent = []
  const hid = {
    devices: () => [{vendorId: 0x048d, productId: 0xc985, usagePage: 0xff89, usage: 0x0007, path: 'lenovo-spec'}],
    HID: class {
      sendFeatureReport(bytes){
        this.lastOp = bytes[1]
        this.lastParam = bytes[4]
        this.lastIdx = bytes[5]
        sent.push([bytes[0], bytes[1], bytes[4], bytes[5]])
        return bytes.length
      }
      getFeatureReport(){
        const b = Buffer.alloc(960)
        b[0] = 0x07
        b[1] = this.lastOp
        if(this.lastOp === 0xd1){ b[4] = 0 } // Compatible
        else if(this.lastOp === 0xc4){ b[5] = 2; b[6] = 2 } // 2 rows x 2 cols
        else if(this.lastOp === 0xc5 && this.lastParam === 7){
          // 3-byte KeyPageItem stride: [index, keyCodeLo, keyCodeHi]
          b[6] = 0; b.writeUInt16LE(0x0010 + this.lastIdx * 2, 7)
          b[9] = 1; b.writeUInt16LE(0x0011 + this.lastIdx * 2, 10)
        }else if(this.lastOp === 0xca){ b[4] = 3 } // Profile 3
        return b
      }
      close(){}
    }
  }
  const found = scanLenovo(hid)
  assert.equal(found.length, 1)
  assert.equal(found[0].driver, 'lenovo-spectrum')
  assert.equal(found[0].points.length, 4)
  assert.equal(found[0].meta.profile, 3)

  const drv = openLenovoSpectrum(found[0].path, hid, found[0].meta)
  drv.send([[10, 20, 30], [40, 50, 60], [70, 80, 90], [100, 110, 120]])
  const rel = drv.close()
  assert.equal(rel.released, true)
  assert.deepEqual(sent.at(-1), [0x07, 0xd0, 0x02, 0x03]) // AuroraStop on profile 3
})

test('ASUS ROG / TUF Aura probe detects 4-zone vs 1-zone and builds Direct packets', () => {
  assert.equal(matchesAsusAura({vendorId: 0x0b05, productId: 0x19b6, usagePage: 0xff31}), true)
  assert.equal(matchesAsusAura({vendorId: 0x0b05, productId: 0x19b6, usagePage: 0x01}), false)

  const single = buildAsusDirectSingle([11, 22, 33])
  assert.equal(single.length, 64)
  assert.deepEqual([...single.subarray(0, 4)], [0x5d, 0xbc, 0x01, 0x01])
  assert.deepEqual([...single.subarray(9, 12)], [11, 22, 33])

  const four = buildAsusDirect4Zone([[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]])
  assert.deepEqual([...four.subarray(0, 5)], [0x5d, 0xbc, 0x00, 0x01, 0x04])
  assert.deepEqual([...four.subarray(9, 21)], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])

  const sent = []
  const hid = {
    devices: () => [{vendorId: 0x0b05, productId: 0x19b6, usagePage: 0xff31, path: 'asus-strix'}],
    HID: class {
      write(bytes){ sent.push(['w', bytes[0], bytes[1]]) }
      getFeatureReport(){
        const b = Buffer.alloc(64)
        b.set([0x5d, 0x05, 0x20, 0x31, 0x00, 0x20, 0, 0, 0, 0x02]) // MultiZone = 4 zones
        return b
      }
      sendFeatureReport(bytes){ sent.push(['f', bytes[0], bytes[1]]); return bytes.length }
      close(){}
    }
  }
  const found = scanAsusAura(hid)
  assert.equal(found.length, 1)
  assert.equal(found[0].zoneCount, 4)
  const drv = openAsusAura(found[0].path, hid, found[0].meta)
  drv.send([[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]])
  const rel = drv.close({fallbackColor: [9, 8, 7]})
  assert.equal(rel.released, true)
  assert.equal(rel.fallbackApplied, true)
})

test('MSI Mystic Light ignores desktop motherboards and restores flash on Stop', () => {
  assert.equal(matchesMsiMysticLight({vendorId: 0x1462, productId: 0x1562, usagePage: 0xff00}), true)
  // Desktop motherboard PIDs 0x7B00..0x7FFF must never match.
  assert.equal(matchesMsiMysticLight({vendorId: 0x1462, productId: 0x7c95, usagePage: 0xff00}), false)
  assert.equal(matchesMsiSteelSeries3Zone({vendorId: 0x1770, productId: 0xff00}), true)

  const pkt = buildMsiMysticPacket(0x01, [0x04])
  assert.equal(pkt.length, 64)
  assert.deepEqual([...pkt.subarray(0, 3)], [0x02, 0x01, 0x04])

  const ss = buildMsiSteelSeriesColor(2, [10, 20, 30])
  assert.deepEqual([...ss], [0x01, 0x02, 0x42, 2, 10, 20, 30, 0xec])

  const cmds = []
  const hid = {
    devices: () => [
      {vendorId: 0x1462, productId: 0x1562, usagePage: 0xff00, path: 'msi-ml'},
      {vendorId: 0x1770, productId: 0xff00, usagePage: 0xff00, path: 'msi-ss'}
    ],
    HID: class {
      sendFeatureReport(bytes){ cmds.push([bytes[0], bytes[1], bytes[2]]); return bytes.length }
      getFeatureReport(){ return Buffer.alloc(64) }
      close(){}
    }
  }
  const found = scanMsi(hid)
  assert.equal(found.length, 2)
  const ml = openMsiMysticLight('msi-ml', hid)
  ml.send([[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]])
  const rel = ml.close()
  assert.equal(rel.released, true)
  // Last command before close must be P_LOAD (0xB0) to restore saved flash profile.
  assert.deepEqual(cmds.at(-1), [0x02, 0xb0, 0x00])

  const ssDrv = openMsiSteelSeries3Zone('msi-ss', hid)
  ssDrv.send([[10, 20, 30], [40, 50, 60], [70, 80, 90]])
  assert.equal(ssDrv.close().released, true)
})

test('Acer ENE KB5130 4-zone and Chicony PH16 per-key packets match upstream spec', () => {
  assert.equal(matchesAcerEne({vendorId: 0x0cf2, productId: 0x5130}), true)
  assert.equal(matchesAcerPh16({vendorId: 0x04f2, productId: 0x0117, usagePage: 0xff02}), true)

  const ene = buildAcerEneStaticReport(0x04, [12, 34, 56], 80)
  assert.deepEqual([...ene], [0xa4, 0x21, 0x02, 80, 0, 0, 12, 34, 56, 0x04, 0])

  const p = buildPh16Packet(0x08, 0x02, 0x33, 0x05, 50, 0x08, 0x01)
  assert.equal(p.length, 8)
  const sum = p.subarray(0, 7).reduce((a, b) => a + b, 0)
  assert.equal(p[7], (0xff - sum) & 0xff)

  const chunks = buildPh16FrameChunks(Array.from({length: 128}, (_, i) => [i, 255 - i, 42]))
  assert.equal(chunks.length, 8)
  assert.equal(chunks[0].length, 65)
  assert.deepEqual([...chunks[0].subarray(0, 5)], [0x00, 0x00, 0, 255, 42])

  const hid = {
    devices: () => [
      {vendorId: 0x0cf2, productId: 0x5130, path: 'acer-ene'},
      {vendorId: 0x04f2, productId: 0x0117, usagePage: 0xff02, path: 'acer-ph16'}
    ],
    HID: class {
      constructor(path){ this.path = path }
      getFeatureReport(id){
        if(id === 0xa1) return Buffer.from([0xa1, 1, 0x21, 0, 0, 0, 0, 0, 0, 0, 0])
        if(id === 0xa3) return Buffer.from([0xa3, 0x21, 0, 0, 4, 0xff, 0, 0, 0])
        return Buffer.alloc(9)
      }
      sendFeatureReport(b){ return b.length }
      write(b){ return b.length }
      close(){}
    }
  }
  const found = scanAcer(hid)
  assert.equal(found.length, 2)
  assert.equal(found[0].driver, 'acer-ene-4zone')
  assert.equal(found[1].driver, 'acer-ph16-perkey')
  assert.equal(found[1].points.length, 128)

  const eneDrv = openAcerEne('acer-ene', hid)
  eneDrv.send([[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]])
  assert.equal(eneDrv.close().released, true)

  const phDrv = openAcerPh16('acer-ph16', hid)
  phDrv.send(Array.from({length: 128}, () => [50, 100, 150]))
  assert.equal(phDrv.close({fallbackColor: [10, 20, 30]}).fallbackApplied, true)
})

test('Generic HID LampArray skips HP OMEN and chunks multi-LED updates with UpdateComplete', () => {
  // HP OMEN VHF must stay on the dedicated OMEN driver.
  assert.equal(matchesGenericLampArray({
    vendorId: 0x0461, productId: 0x0003, usagePage: 0x59, usage: 0x01,
    path: 'abc#HID_DEVICE_SYSTEM_VHF#test'
  }), false)
  // Any other Windows Dynamic Lighting keyboard matches.
  assert.equal(matchesGenericLampArray({
    vendorId: 0x1532, productId: 0x0255, usagePage: 0x59, usage: 0x01,
    path: 'razer-dynamic'
  }), true)

  const attr = Buffer.alloc(23)
  attr[0] = 0x01
  attr.writeUInt16LE(12, 1)
  attr.writeUInt32LE(300000, 3)
  attr.writeUInt32LE(120000, 7)
  attr.writeUInt32LE(1, 15) // Keyboard
  attr.writeUInt32LE(16000, 19)
  const parsed = parseLampArrayAttributes(attr)
  assert.equal(parsed.lampCount, 12)
  assert.equal(parsed.kind, 1)

  const pkts = buildLampMultiUpdateReports(Array.from({length: 12}, (_, i) => [i, i * 2, i * 3]))
  assert.equal(pkts.length, 2)
  assert.equal(pkts[0][1], 8)
  assert.equal(pkts[0][2], 0x00) // not last
  assert.equal(pkts[1][1], 4)
  assert.equal(pkts[1][2], 0x01) // UpdateComplete

  const ops = []
  const hid = {
    devices: () => [{
      vendorId: 0x1532, productId: 0x0255, usagePage: 0x59, usage: 0x01,
      manufacturer: 'Razer', product: 'Blade Dynamic', path: 'razer-dynamic'
    }],
    HID: class {
      getFeatureReport(id){
        if(id === 0x01) return attr
        const r = Buffer.alloc(32)
        r[0] = 0x03
        r.writeUInt32LE(this.lastLamp * 25000, 3)
        r.writeUInt32LE((this.lastLamp % 2) * 50000, 7)
        return r
      }
      sendFeatureReport(b){
        if(b[0] === 0x02) this.lastLamp = b[1] | (b[2] << 8)
        ops.push([b[0], b[1]])
        return b.length
      }
      close(){}
    }
  }
  const found = scanGenericLampArray(hid)
  assert.equal(found.length, 1)
  assert.equal(found[0].driver, 'hid-lamparray')
  assert.equal(found[0].points.length, 12)
  const drv = openGenericLampArray(found[0].path, hid, found[0].meta)
  drv.send(Array.from({length: 12}, () => [20, 40, 60]))
  const rel = drv.close()
  assert.equal(rel.released, true)
  assert.deepEqual(ops.at(-1), [0x06, 0x01]) // autonomous restored
})

test('Lenovo Spectrum discards stale and truncated keymap responses', () => {
  const probe = page => probeLenovoSpectrum({
    sendFeatureReport(b){ this.op = b[1] },
    getFeatureReport(){
      if(this.op === 0xd1) return [7, this.op, 0, 0, 0]
      if(this.op === 0xc4) return [7, this.op, 0, 0, 0, 1, 2]
      return page
    }
  })
  assert.equal(probe([7, 0xc5, 0, 0, 0, 0, 0, 1, 0]), null)
  assert.equal(probe([7, 0xc4, 0, 0, 0, 0, 0, 1, 0, 1, 2, 0]), null)
})

test('Native output rejects partial Acer and MSI feature and data transfers', () => {
  for(const [driver, count, short] of [
    ['acer-ene-4zone', 4, 'feature'], ['acer-ph16-perkey', 128, 'write'],
    ['msi-mystic', 4, 'feature'], ['msi-steelseries-perkey', msiPerKeyEntries.length, 'write']
  ]){
    const device = openNativeDriver({driver, path: 'mock'}, {HID: class {
      sendFeatureReport(b){ return b.length - Number(short === 'feature') }
      write(b){ return b.length - Number(short === 'write') }
      close(){}
    }})
    assert.throws(() => device.send(Array.from({length:count}, () => [5,10,15])), /Incomplete/)
    device.close()
  }
})

test('Lenovo and generic LampArray still relinquish control if the final color fails', () => {
  for(const driver of ['lenovo-spectrum', 'hid-lamparray']){
    const ops = []
    let fail = false
    const device = openNativeDriver({driver, path:'mock', meta:{keyCodes:[1], lampCount:1}}, {HID: class {
      sendFeatureReport(b){
        if(fail && (b[0] === 4 || b[1] === 0xa1)) throw Error('fallback failed')
        ops.push(b.slice(0,5))
        return b.length
      }
      close(){}
    }})
    device.send([[1,2,3]])
    fail = true
    assert.deepEqual(device.close({fallbackColor:[9,8,7]}), {released:true, fallbackApplied:false, error:'fallback failed'})
    if(driver === 'lenovo-spectrum') assert.equal(ops.at(-1)[4], 2)
    else assert.deepEqual(ops.at(-1).slice(0,2), [6,1])
  }
})

test('Unified registry scans multiple brands and streams Lenovo via session manager', async () => {
  let enumerations = 0
  const hid = {
    devices: (vid, pid) => {
      enumerations++
      const all = [
        {vendorId: 0x048d, productId: 0xc975, usagePage: 0xff89, usage: 0x00cc, path: 'lenovo-l5p'},
        {vendorId: 0x1770, productId: 0xff00, usagePage: 0xff00, path: 'msi-ss'}
      ]
      if(vid !== undefined) return all.filter(d => d.vendorId === vid && (pid === undefined || d.productId === pid))
      return all
    },
    HID: class {
      sendFeatureReport(b){ return b.length }
      close(){}
    }
  }
  const registry = makeNativeRegistry(hid)
  const found = registry.scan()
  assert.equal(enumerations, 1)
  assert.equal(found.length, 2)
  assert.deepEqual(found.map(d => d.driver), ['lenovo-4zone', 'msi-steelseries-3zone'])

  let workerDesc = null
  const mgr = createSessionManager({
    native: registry,
    spawnWorker: desc => {
      workerDesc = desc
      const w = new EventEmitter()
      w.postMessage = msg => {
        if(msg?.type === 'stop') setImmediate(() => w.emit('message', {type: 'released', ok: true, fallbackApplied: false}))
      }
      setImmediate(() => w.emit('message', {type: 'ready'}))
      return w
    }
  })
  const lenovo = found[0]
  mgr.start(lenovo.id, {name: lenovo.name})
  assert.equal(workerDesc.driver, 'lenovo-4zone')
  assert.equal(workerDesc.path, 'lenovo-l5p')
  assert.equal(mgr.status().device.brand, 'Lenovo')
  const res = await mgr.stop({reason: 'test'})
  assert.equal(res.state, 'released')
  assert.equal(res.ok, true)
})

test('ASUS ROG Per-Key 178-LED Aura probe and chunked 0xBC packets', () => {
  const frame = Array.from({length: ASUS_PERKEY_LED_COUNT}, (_, i) => [i & 0xff, (255 - i) & 0xff, 42])
  const pkts = buildAsusDirectPerKeyPackets(frame)
  // 167 keys / 16 per packet = 11 chunks + 1 tail commit packet = 12 packets.
  assert.equal(pkts.length, 12)
  assert.deepEqual([...pkts[0].subarray(0, 8)], [0x5d, 0xbc, 0x00, 0x01, 0x01, 0x01, 0, 16])
  assert.deepEqual([...pkts[0].subarray(9, 12)], [0, 255, 42])
  assert.equal(pkts[10][6], 160)
  assert.equal(pkts[10][7], 7) // remaining 7 keys
  assert.deepEqual([...pkts[11].subarray(0, 5)], [0x5d, 0xbc, 0x00, 0x01, 0x04]) // tail commit

  const sent = []
  const hid = {
    devices: () => [{vendorId: 0x0b05, productId: 0x19b6, usagePage: 0xff31, path: 'asus-perkey'}],
    HID: class {
      write(){}
      getFeatureReport(){
        const b = Buffer.alloc(64)
        b.set([0x5d, 0x05, 0x20, 0x31, 0x00, 0x20, 0, 0, 0, 0x03]) // PerKey = 0x03
        return b
      }
      sendFeatureReport(b){ sent.push([b[0], b[1], b[2], b[4]]); return b.length }
      close(){}
    }
  }
  const found = scanAsusAura(hid)
  assert.equal(found.length, 1)
  assert.equal(found[0].layout, '0')
  assert.equal(found[0].points.length, 178)
  const drv = openAsusAura(found[0].path, hid, found[0].meta)
  drv.send(frame)
  assert.deepEqual(sent[0], [0x5d, 0xbc, 0x00, 0x00]) // PerKey init
  assert.equal(sent.length, 13) // 1 init + 12 packets
  assert.equal(drv.close().released, true)
})

test('MSI SteelSeries Per-Key 1038:1122 region packets and refresh report', () => {
  assert.equal(matchesMsiPerKey({vendorId: 0x1038, productId: 0x1122, usagePage: 0xff00}), true)
  const pkt = buildMsiPerKeyRegionPacket('alphanum', [[4, [10, 20, 30]], [5, [40, 50, 60]]])
  assert.equal(pkt.length, 524)
  assert.deepEqual([...pkt.subarray(0, 4)], [0x0e, 0x00, 0x2a, 0x00])
  assert.deepEqual([...pkt.subarray(4, 16)], [10, 20, 30, 0, 0, 0, 0, 0, 0, 1, 0, 4])
  assert.deepEqual([...pkt.subarray(522, 524)], [0x08, 0x39])
  const ref = buildMsiPerKeyRefreshPacket()
  assert.equal(ref.length, 64)
  assert.equal(ref[0], 0x09)

  const ops = []
  const hid = {
    devices: () => [{vendorId: 0x1038, productId: 0x1122, usagePage: 0xff00, path: 'msi-pk'}],
    HID: class {
      sendFeatureReport(b){ ops.push(['f', b.length, b[2]]); return b.length }
      write(b){ ops.push(['w', b.length, b[0]]); return b.length }
      close(){}
    }
  }
  const found = scanMsi(hid)
  assert.equal(found.length, 1)
  assert.equal(found[0].driver, 'msi-steelseries-perkey')
  assert.equal(found[0].points.length, msiPerKeyEntries.length)
  const drv = openMsiPerKey('msi-pk', hid)
  drv.send(msiPerKeyEntries.map(() => [25, 50, 75]))
  assert.equal(ops.filter(o => o[0] === 'f').length, 4) // 4 regions
  assert.deepEqual(ops.at(-1), ['w', 64, 0x09]) // refresh output report
  assert.equal(drv.close({fallbackColor: [1, 2, 3]}).fallbackApplied, true)
})

test('Dell Alienware AlienFX v4 (187C) and Darfon v5 (0D62) packet protocols', () => {
  assert.equal(matchesAlienwareV4({vendorId: 0x187c, productId: 0x0550, usagePage: 0xff00}), true)
  assert.equal(matchesAlienwareV5({vendorId: 0x0d62, productId: 0xb500, usagePage: 0xff89, usage: 0x00cc}), true)

  const v4Ctrl = buildAlienwareV4Control(3)
  assert.equal(v4Ctrl.length, 34)
  assert.deepEqual([...v4Ctrl.subarray(0, 7)], [0x00, 0x03, 0x21, 0x00, 0x03, 0xff, 0xff])
  const v4Col = buildAlienwareV4SetOneColor([11, 22, 33], [2])
  assert.deepEqual([...v4Col.subarray(0, 9)], [0x00, 0x03, 0x27, 11, 22, 33, 0x00, 1, 2])

  const v5Pkts = buildAlienwareV5ColorPackets([[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]])
  assert.equal(v5Pkts.length, 1)
  assert.equal(v5Pkts[0].length, 64)
  assert.deepEqual([...v5Pkts[0].subarray(0, 12)], [0xcc, 0x8c, 0x02, 0x00, 1, 1, 2, 3, 2, 4, 5, 6])

  const v4Writes = [], v5Writes = []
  const hid = {
    devices: () => [
      {vendorId: 0x0d62, productId: 0xb500, usagePage: 0xff89, usage: 0x00cc, path: 'aw-v5'},
      {vendorId: 0x187c, productId: 0x0550, usagePage: 0xff00, path: 'aw-v4'}
    ],
    HID: class {
      constructor(p){ this.p = p }
      sendFeatureReport(b){ v5Writes.push([b[0], b[1], b[2]]); return b.length }
      write(b){ v4Writes.push([b[1], b[2], b[4]]); return b.length }
      close(){}
    }
  }
  const found = scanAlienware(hid)
  assert.equal(found.length, 2)
  assert.deepEqual(found.map(d => d.driver), ['alienware-v5', 'alienware-v4'])

  const d5 = openAlienwareV5('aw-v5', hid)
  d5.send([[10, 20, 30], [40, 50, 60], [70, 80, 90], [100, 110, 120]])
  assert.deepEqual(v5Writes.at(-1), [0xcc, 0x8b, 0x01]) // COMMV5_update
  assert.equal(d5.close().released, true)

  const d4 = openAlienwareV4('aw-v4', hid)
  d4.send([[10, 20, 30], [40, 50, 60], [70, 80, 90], [100, 110, 120]])
  assert.deepEqual(v4Writes.at(-1), [0x03, 0x21, 0x03]) // Finish and play
  assert.equal(d4.close().released, true)
})

test('ITE 8291r3 TongFang/XMG/Gigabyte per-key 6x21 row buffer and control reports', () => {
  assert.equal(matchesIte8291({vendorId: 0x048d, productId: 0xce00, usagePage: 0xff89}), true)
  assert.equal(matchesIte8291({vendorId: 0x048d, productId: 0xce00, usagePage: 0x01}), false)

  const um = buildIte8291UserMode(50, false)
  assert.deepEqual([...um], [0x00, 0x08, 0x02, 0x33, 0x00, 50, 0x00, 0x00, 0x00])

  const row = Array.from({length: 21}, (_, c) => [c + 1, c + 30, c + 60])
  const rb = buildIte8291RowBuffer(row)
  assert.equal(rb.length, 66) // report ID 0 + 65-byte row payload
  assert.equal(rb[2], 60) // blue col 0
  assert.equal(rb[23], 30) // green col 0
  assert.equal(rb[44], 1) // red col 0

  const ctrl = [], rows = []
  const hid = {
    devices: () => [{vendorId: 0x048d, productId: 0x6004, usagePage: 0xff89, path: 'ite-8291'}],
    HID: class {
      sendFeatureReport(b){ ctrl.push(b[1]); return b.length }
      write(b){ rows.push(b.length); return b.length }
      close(){}
    }
  }
  const found = scanIte8291(hid)
  assert.equal(found.length, 1)
  assert.equal(found[0].driver, 'ite8291-perkey')
  assert.equal(found[0].points.length, ITE8291_LEDS)
  const drv = openIte8291('ite-8291', hid)
  drv.send(Array.from({length: ITE8291_LEDS}, () => [12, 34, 56]))
  assert.deepEqual(ctrl, [0x08, 0x16, 0x16, 0x16, 0x16, 0x16, 0x16])
  assert.equal(rows.length, 6)
  assert.equal(drv.close().released, true)
})

test('Razer Blade 91-byte XOR-checksum HID static report', () => {
  assert.equal(matchesRazerBlade({vendorId: 0x1532, productId: 0x0276, path: 'hid#vid_1532&pid_0276&mi_02#test'}), true)
  assert.equal(matchesRazerBlade({vendorId: 0x1532, productId: 0x0276, path: 'hid#vid_1532&pid_0276&mi_00#test'}), false)

  const rep = buildRazerStaticReport([120, 45, 210])
  assert.equal(rep.length, 91)
  assert.equal(rep[0], 0x00) // Report ID
  assert.deepEqual([...rep.subarray(1, 13)], [0, 3, 0, 0, 0, 4, 3, 10, 6, 120, 45, 210])
  let xor = 0
  for(let i = 3; i <= 88; i++) xor ^= rep[i]
  assert.equal(rep[89], xor)

  const sent = []
  const hid = {
    devices: () => [{vendorId: 0x1532, productId: 0x0276, path: 'hid#vid_1532&pid_0276&mi_02#blade'}],
    HID: class {
      sendFeatureReport(b){ sent.push(b.length); return b.length }
      getFeatureReport(){ return Buffer.alloc(91) }
      close(){}
    }
  }
  const found = scanRazerBlade(hid)
  assert.equal(found.length, 1)
  assert.equal(found[0].driver, 'razer-blade')
  const drv = openRazerBlade(found[0].path, hid)
  drv.send([[10, 20, 30]])
  assert.equal(sent[0], 91)
  assert.equal(drv.close({fallbackColor: [5, 5, 5]}).fallbackApplied, true)
})
