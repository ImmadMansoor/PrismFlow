// MSI Laptop RGB HID drivers (Mystic Light 4-zone + SteelSeries 3-zone).
// Protocol adapted from:
//   - blue0x1/mystickeys (MIT) mystickeys/backends.py
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'

export const MSI_MYSTIC_VID = 0x1462
export const MSI_MYSTIC_PIDS = new Set([
  0x1601, 0x1603, 0x1605,
  0x1562, 0x1563, 0x1564,
  0x1570, 0x1572
])

export const MSI_STEELSERIES_VID = 0x1770
export const MSI_STEELSERIES_PID = 0xff00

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

// --- MSI Mystic Light 4-Zone (1462:156x / 160x) ---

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
  // Effect 1 (steady), speed 300 ticks (0x012C LE), fixed header [0, 0, 15, 1, direction=1],
  // keyframes: t=0 -> rgb, t=100 -> rgb.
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

  function sendPacket(cmdId, payload = []){
    const buf = buildMsiMysticPacket(cmdId, payload)
    handle.sendFeatureReport([...buf])
    try{ handle.getFeatureReport(0x01, 64) }catch{}
  }

  return {
    send(colors){
      if(!Array.isArray(colors) || colors.length !== 4) throw Error('Invalid MSI Mystic Light frame')
      for(let z = 0; z < 4; z++){
        sendPacket(0x01, [1 << z]) // P_SELECT zone bitmask
        sendPacket(0x02, buildMsiMysticSteadyPayload(colors[z])) // P_EFFECT steady (RAM only, no flash wear)
      }
      active = true
    },
    close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active){
          if(Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3 &&
            options.fallbackColor.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
            sendPacket(0x01, [0xff])
            sendPacket(0x02, buildMsiMysticSteadyPayload(options.fallbackColor))
            fallbackApplied = true
          }else{
            // P_LOAD (0xB0): reload the effect saved in keyboard flash.
            sendPacket(0xb0)
          }
        }
      }catch(e){
        released = false
        error = e.message
      }finally{
        active = false
        const h = handle
        handle = null
        try{ h.close() }catch(e){ if(!error) error = e.message; released = false }
      }
      return {released, fallbackApplied, error}
    }
  }
}

// --- MSI SteelSeries 3-Zone (1770:FF00) ---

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

  return {
    send(colors){
      if(!Array.isArray(colors) || colors.length !== 3) throw Error('Invalid MSI 3-zone frame')
      for(let i = 0; i < 3; i++){
        handle.sendFeatureReport([...buildMsiSteelSeriesColor(i + 1, colors[i])])
      }
      handle.sendFeatureReport([...buildMsiSteelSeriesMode(0x01)])
      active = true
    },
    close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
          for(let i = 1; i <= 3; i++){
            handle.sendFeatureReport([...buildMsiSteelSeriesColor(i, options.fallbackColor)])
          }
          handle.sendFeatureReport([...buildMsiSteelSeriesMode(0x01)])
          fallbackApplied = true
        }
      }catch(e){
        released = false
        error = e.message
      }finally{
        active = false
        const h = handle
        handle = null
        try{ h.close() }catch(e){ if(!error) error = e.message; released = false }
      }
      return {released, fallbackApplied, error}
    }
  }
}

export function scanMsi(hid){
  const list = hid.devices()
  const seen = new Set()
  const out = []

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
