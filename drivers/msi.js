// MSI Laptop RGB HID drivers:
//   1. Mystic Light 4-Zone (0x1462:0x156x/160x) — adapted from blue0x1/mystickeys (MIT)
//   2. SteelSeries 3-Zone (0x1770:0xFF00) — adapted from blue0x1/mystickeys (MIT)
//   3. SteelSeries Per-Key (0x1038:0x1122, GE/GS/GT/Stealth/Raider) — adapted from Askannz/msi-perkeyrgb (MIT)
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'
import {reportDriver} from './reports.js'

export const MSI_MYSTIC_VID = 0x1462
export const MSI_MYSTIC_PIDS = new Set([
  0x1601, 0x1603, 0x1605,
  0x1562, 0x1563, 0x1564,
  0x1570, 0x1572
])

export const MSI_STEELSERIES_VID = 0x1770
export const MSI_STEELSERIES_PID = 0xff00

export const MSI_PERKEY_VID = 0x1038
export const MSI_PERKEY_PID = 0x1122

export const msi4ZonePoints = [
  [0.125, 0.5],
  [0.375, 0.5],
  [0.625, 0.5],
  [0.875, 0.5]
]
export const msi3ZonePoints = [
  [1 / 6, 0.5],
  [0.5, 0.5],
  [5 / 6, 0.5]
]

export const MSI_HANDOFF =
  'Mystic Light restored its flash profile on Stop. If MSI Center or SteelSeries GG was managing lighting, reopen it to resume vendor effects.'

// --- 1. MSI Mystic Light 4-Zone (1462:156x / 160x) ---

export function matchesMsiMysticLight(d){
  if(!d || d.vendorId !== MSI_MYSTIC_VID) return false
  // Never touch desktop motherboard Mystic Light controllers (0x7B00..0x7FFF).
  if(d.productId >= 0x7b00 && d.productId <= 0x7fff) return false
  if(!MSI_MYSTIC_PIDS.has(d.productId)) return false
  return d.usagePage >= 0xff00
}

export function buildMsiMysticPacket(cmdId, payload = []){
  const buf = Buffer.alloc(64)
  buf[0] = 0x02 // REPORT_WRITE
  buf[1] = cmdId & 0xff
  for(let i = 0; i < payload.length && i + 2 < 64; i++){
    buf[2 + i] = payload[i] & 0xff
  }
  return buf
}

export function buildMsiMysticSteadyPayload(rgb){
  const [r, g, b] = rgb
  return [
    0x01,
    0x2c, 0x01,
    0x00, 0x00, 0x0f, 0x01, 0x01,
    0x00, r, g, b,
    100, r, g, b
  ]
}

export function openMsiMysticLight(path, hid){
  let handle = new hid.HID(path)
  let active = false

  function* sendPacket(cmdId, payload = []){
    const buf = buildMsiMysticPacket(cmdId, payload)
    yield handle.sendFeatureReport(buf)
    try{ yield handle.getFeatureReport(0x01, 64) }catch{}
  }

  return reportDriver({
    *send(colors){
      if(!Array.isArray(colors) || colors.length !== 4) throw Error('Invalid MSI Mystic Light frame')
      for(let z = 0; z < 4; z++){
        yield* sendPacket(0x01, [1 << z])
        yield* sendPacket(0x02, buildMsiMysticSteadyPayload(colors[z]))
      }
      active = true
    },
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active){
          if(Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3 &&
            options.fallbackColor.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
            yield* sendPacket(0x01, [0xff])
            yield* sendPacket(0x02, buildMsiMysticSteadyPayload(options.fallbackColor))
            fallbackApplied = true
          }else{
            // P_LOAD (0xB0): reload the effect saved in keyboard flash.
            yield* sendPacket(0xb0)
          }
        }
      }catch(e){
        released = false
        error = e.message
      }finally{
        active = false
        const h = handle
        handle = null
        try{ yield h.close() }catch(e){ if(!error) error = e.message; released = false }
      }
      return {released, fallbackApplied, error}
    }
  })
}

// --- 2. MSI SteelSeries 3-Zone (1770:FF00) ---

export function matchesMsiSteelSeries3Zone(d){
  return Boolean(d && d.vendorId === MSI_STEELSERIES_VID && d.productId === MSI_STEELSERIES_PID)
}

export function buildMsiSteelSeriesColor(region, rgb){
  return Buffer.from([0x01, 0x02, 0x42, region & 0xff, rgb[0] & 0xff, rgb[1] & 0xff, rgb[2] & 0xff, 0xec])
}

export function buildMsiSteelSeriesMode(mode = 0x01){
  return Buffer.from([0x01, 0x02, 0x41, mode & 0xff, 0x00, 0x00, 0x00, 0xec])
}

export function openMsiSteelSeries3Zone(path, hid){
  let handle = new hid.HID(path)
  let active = false

  return reportDriver({
    *send(colors){
      if(!Array.isArray(colors) || colors.length !== 3) throw Error('Invalid MSI 3-zone frame')
      for(let i = 0; i < 3; i++){
        yield handle.sendFeatureReport(buildMsiSteelSeriesColor(i + 1, colors[i]))
      }
      yield handle.sendFeatureReport(buildMsiSteelSeriesMode(0x01))
      active = true
    },
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
          for(let i = 1; i <= 3; i++){
            yield handle.sendFeatureReport(buildMsiSteelSeriesColor(i, options.fallbackColor))
          }
          yield handle.sendFeatureReport(buildMsiSteelSeriesMode(0x01))
          fallbackApplied = true
        }
      }catch(e){
        released = false
        error = e.message
      }finally{
        active = false
        const h = handle
        handle = null
        try{ yield h.close() }catch(e){ if(!error) error = e.message; released = false }
      }
      return {released, fallbackApplied, error}
    }
  })
}

// --- 3. MSI SteelSeries Per-Key (1038:1122, Askannz/msi-perkeyrgb MIT) ---

export const MSI_PERKEY_REGIONS = {
  alphanum: {
    code: 0x2a,
    keys: [
      4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,
      30,31,32,33,34,35,36,37,38,39,58,59,60,61,62,63
    ]
  },
  enter: {
    code: 0x0b,
    keys: [40,49,50,100,135,136,137,138,139,144,145]
  },
  modifiers: {
    code: 0x18,
    keys: [41,42,43,44,45,46,47,48,51,52,53,54,55,56,57,101,224,225,226,227,228,229,230,240]
  },
  numpad: {
    code: 0x24,
    keys: [
      64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,
      88,89,90,91,92,93,94,95,96,97,98,99
    ]
  }
}

// Approximate normalized (x, y) coordinates for USB HID Usage keycodes (0x04..0xF0) on a standard laptop layout.
const HID_KEY_POS = {
  41:[0.03,0.08],58:[0.10,0.08],59:[0.16,0.08],60:[0.22,0.08],61:[0.28,0.08],62:[0.35,0.08],63:[0.41,0.08],
  64:[0.47,0.08],65:[0.53,0.08],66:[0.60,0.08],67:[0.66,0.08],68:[0.72,0.08],69:[0.78,0.08],70:[0.83,0.08],73:[0.88,0.08],76:[0.93,0.08],
  53:[0.03,0.25],30:[0.09,0.25],31:[0.15,0.25],32:[0.21,0.25],33:[0.27,0.25],34:[0.33,0.25],35:[0.39,0.25],36:[0.45,0.25],37:[0.51,0.25],38:[0.57,0.25],39:[0.63,0.25],45:[0.69,0.25],46:[0.75,0.25],42:[0.81,0.25],
  43:[0.05,0.42],20:[0.12,0.42],26:[0.18,0.42],8:[0.24,0.42],21:[0.30,0.42],23:[0.36,0.42],28:[0.42,0.42],24:[0.48,0.42],12:[0.54,0.42],18:[0.60,0.42],19:[0.66,0.42],47:[0.72,0.42],48:[0.78,0.42],49:[0.83,0.42],
  57:[0.05,0.58],4:[0.13,0.58],22:[0.19,0.58],7:[0.25,0.58],9:[0.31,0.58],10:[0.37,0.58],11:[0.43,0.58],13:[0.49,0.58],14:[0.55,0.58],15:[0.61,0.58],51:[0.67,0.58],52:[0.73,0.58],40:[0.80,0.58],
  225:[0.06,0.75],29:[0.15,0.75],27:[0.21,0.75],6:[0.27,0.75],25:[0.33,0.75],5:[0.39,0.75],17:[0.45,0.75],16:[0.51,0.75],54:[0.57,0.75],55:[0.63,0.75],56:[0.69,0.75],229:[0.77,0.75],82:[0.83,0.75],
  224:[0.04,0.92],227:[0.11,0.92],226:[0.18,0.92],44:[0.38,0.92],230:[0.58,0.92],240:[0.65,0.92],228:[0.72,0.92],80:[0.78,0.92],81:[0.83,0.92],79:[0.88,0.92],
  83:[0.89,0.25],84:[0.93,0.25],85:[0.96,0.25],86:[0.98,0.25],
  95:[0.89,0.42],96:[0.93,0.42],97:[0.96,0.42],87:[0.98,0.50],
  92:[0.89,0.58],93:[0.93,0.58],94:[0.96,0.58],
  89:[0.89,0.75],90:[0.93,0.75],91:[0.96,0.75],88:[0.98,0.82],
  98:[0.91,0.92],99:[0.96,0.92]
}

export const msiPerKeyEntries = []
for(const [regionName, {keys}] of Object.entries(MSI_PERKEY_REGIONS)){
  for(let i = 0; i < keys.length; i++){
    const code = keys[i]
    const fallbackX = regionName === 'numpad' ? 0.92 : regionName === 'enter' ? 0.80 : (i + 0.5) / keys.length * 0.85
    const pos = HID_KEY_POS[code] || [fallbackX, 0.5]
    msiPerKeyEntries.push({region: regionName, code, pos})
  }
}
export const msiPerKeyPoints = msiPerKeyEntries.map(e => e.pos)

export function matchesMsiPerKey(d){
  if(!d || d.vendorId !== MSI_PERKEY_VID) return false
  if(d.productId === MSI_PERKEY_PID) return d.usagePage >= 0xff00 || d.interface === 0
  return false
}

export function buildMsiPerKeyRegionPacket(regionName, keyColorPairs){
  const reg = MSI_PERKEY_REGIONS[regionName]
  if(!reg) throw Error('Unknown MSI per-key region: ' + regionName)
  // 4-byte header + 42 * 12-byte key blocks + 16-byte tail = 524 bytes.
  const buf = Buffer.alloc(524)
  buf[0] = 0x0e
  buf[1] = 0x00
  buf[2] = reg.code
  buf[3] = 0x00
  const count = Math.min(42, keyColorPairs.length)
  for(let k = 0; k < count; k++){
    const [keycode, rgb] = keyColorPairs[k]
    const off = 4 + k * 12
    buf[off] = rgb[0] & 0xff
    buf[off + 1] = rgb[1] & 0xff
    buf[off + 2] = rgb[2] & 0xff
    buf[off + 9] = 0x01
    buf[off + 11] = keycode & 0xff
  }
  buf[522] = 0x08
  buf[523] = 0x39
  return buf
}

export function buildMsiPerKeyRefreshPacket(){
  const buf = Buffer.alloc(64)
  buf[0] = 0x09
  return buf
}

export function openMsiPerKey(path, hid){
  let handle = new hid.HID(path)
  let active = false

  function* sendFrame(colors){
    if(!Array.isArray(colors) || colors.length !== msiPerKeyEntries.length){
      throw Error('Invalid MSI per-key frame')
    }
    const byRegion = {alphanum: [], enter: [], modifiers: [], numpad: []}
    for(let i = 0; i < msiPerKeyEntries.length; i++){
      const entry = msiPerKeyEntries[i]
      byRegion[entry.region].push([entry.code, colors[i]])
    }
    for(const [regionName, pairs] of Object.entries(byRegion)){
      yield handle.sendFeatureReport(buildMsiPerKeyRegionPacket(regionName, pairs))
    }
    yield handle.write(buildMsiPerKeyRefreshPacket())
    active = true
  }

  return reportDriver({
    send: sendFrame,
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
          yield* sendFrame(msiPerKeyEntries.map(() => options.fallbackColor))
          fallbackApplied = true
        }
      }catch(e){
        released = false
        error = e.message
      }finally{
        active = false
        const h = handle
        handle = null
        try{ yield h.close() }catch(e){ if(!error) error = e.message; released = false }
      }
      return {released, fallbackApplied, error}
    }
  })
}

export function scanMsi(hid){
  const list = hid.devices()
  const seen = new Set()
  const out = []

  for(const d of list.filter(matchesMsiPerKey)){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let probe
    try{ probe = new hid.HID(d.path) }catch{ continue }finally{ try{ probe?.close() }catch{} }
    out.push({
      id: randomUUID(),
      driver: 'msi-steelseries-perkey',
      brand: 'MSI',
      name: `MSI SteelSeries · Per-key (${msiPerKeyEntries.length} keys)`,
      path: d.path,
      native: true,
      layout: '0',
      zoneCount: 0,
      minInterval: 45,
      keepAlive: 2500,
      points: msiPerKeyPoints,
      usages: msiPerKeyEntries.map(key => key.code),
      handoff: MSI_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId}
    })
  }

  for(const d of list.filter(matchesMsiMysticLight)){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let probe
    try{ probe = new hid.HID(d.path) }catch{ continue }finally{ try{ probe?.close() }catch{} }
    const pidHex = d.productId.toString(16).toUpperCase().padStart(4, '0')
    out.push({
      id: randomUUID(),
      driver: 'msi-mystic',
      brand: 'MSI',
      name: `MSI Mystic Light (0x${pidHex}) · 4 zones`,
      path: d.path,
      native: true,
      layout: '4',
      zoneCount: 4,
      minInterval: 50,
      keepAlive: 2500,
      points: msi4ZonePoints,
      handoff: MSI_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId}
    })
  }

  for(const d of list.filter(matchesMsiSteelSeries3Zone)){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let probe
    try{ probe = new hid.HID(d.path) }catch{ continue }finally{ try{ probe?.close() }catch{} }
    out.push({
      id: randomUUID(),
      driver: 'msi-steelseries-3zone',
      brand: 'MSI',
      name: 'MSI SteelSeries · 3 zones',
      path: d.path,
      native: true,
      layout: '3',
      zoneCount: 3,
      minInterval: 33,
      keepAlive: 2500,
      points: msi3ZonePoints,
      handoff: MSI_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId}
    })
  }

  return out
}
