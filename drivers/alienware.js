// Dell Alienware & Dell G-Series AlienFX HID drivers:
//   1. AlienFX API v5 (Darfon 0x0D62, Usage 0xCC, 64-byte Feature Report 0xCC)
//      — Alienware m15/m16/m18/x14/x16/x17/Area-51m notebook RGB keyboards
//   2. AlienFX API v4 (Alienware 0x187C, 34-byte Output Report)
//      — Alienware 4-zone & Dell G15/G16 4-zone gaming laptops
//
// Protocol adapted from:
//   - T-Troll/alienfx-tools (MIT) AlienRGB-SDK/AlienRGB_SDK/AlienRGB_SDK.cpp & alienrgb-controls.h
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'
import {reportDriver} from './reports.js'

export const ALIENWARE_VID = 0x187c
export const DARFON_VID = 0x0d62
export const ALIENWARE_V5_USAGE = 0x00cc

export const alienware4ZonePoints = [
  [0.125, 0.5],
  [0.375, 0.5],
  [0.625, 0.5],
  [0.875, 0.5]
]

export const ALIENWARE_HANDOFF =
  'If Alienware Command Center (AWCC) or AlienFX Tools was managing lighting, reopen it to restore vendor themes.'

// --- AlienFX v5 (Darfon 0x0D62, 64-byte Feature Report 0xCC) ---

export function matchesAlienwareV5(d){
  if(!d || d.vendorId !== DARFON_VID) return false
  return d.usage === ALIENWARE_V5_USAGE && d.usagePage >= 0xff00
}

export function buildAlienwareV5Command(cmdBytes, mods = []){
  const buf = Buffer.alloc(64)
  buf[0] = 0xcc // reportIDList[5]
  for(let i = 0; i < cmdBytes.length && i + 1 < 64; i++){
    buf[1 + i] = cmdBytes[i] & 0xff
  }
  for(const [pos, bytes] of mods){
    for(let i = 0; i < bytes.length && pos + i < 64; i++){
      buf[pos + i] = bytes[i] & 0xff
    }
  }
  return buf
}

export function buildAlienwareV5ColorPackets(colors){
  if(!Array.isArray(colors) || !colors.length) throw Error('Invalid AlienFX v5 frame')
  const packets = []
  for(let start = 0; start < colors.length; start += 15){
    const mods = []
    for(let i = 0; i < 15 && start + i < colors.length; i++){
      const [r, g, b] = colors[start + i]
      // AddV5DataBlock: index + 1, R, G, B at byte offset 4 + i * 4.
      mods.push([4 + i * 4, [(start + i + 1) & 0xff, r & 0xff, g & 0xff, b & 0xff]])
    }
    packets.push(buildAlienwareV5Command([0x8c, 0x02], mods))
  }
  return packets
}

export function openAlienwareV5(path, hid){
  let handle = new hid.HID(path)
  let active = false

  function* sendFrame(colors){
    yield handle.sendFeatureReport(buildAlienwareV5Command([0x94])) // COMMV5_reset
    for(const pkt of buildAlienwareV5ColorPackets(colors)){
      yield handle.sendFeatureReport(pkt)
    }
    yield handle.sendFeatureReport(buildAlienwareV5Command([0x8c, 0x13])) // COMMV5_loop
    yield handle.sendFeatureReport(buildAlienwareV5Command([0x8b, 0x01, 0xff])) // COMMV5_update
    active = true
  }

  return reportDriver({
    send: sendFrame,
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
          const c = options.fallbackColor
          yield* sendFrame([c, c, c, c])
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

// --- AlienFX v4 (Alienware 0x187C, 34-byte Output Report) ---

export function matchesAlienwareV4(d){
  if(!d || d.vendorId !== ALIENWARE_VID) return false
  return d.usagePage >= 0xff00
}

export function buildAlienwareV4Control(controlType){
  const buf = Buffer.alloc(34)
  buf[0] = 0x00 // reportIDList[4]
  buf[1] = 0x03
  buf[2] = 0x21
  buf[3] = 0x00
  buf[4] = controlType & 0xff // 1=start new, 3=finish and play, 4=remove
  buf[5] = 0xff
  buf[6] = 0xff
  return buf
}

export function buildAlienwareV4SetOneColor(rgb, lightIds){
  const buf = Buffer.alloc(34)
  buf[0] = 0x00
  buf[1] = 0x03
  buf[2] = 0x27
  buf[3] = rgb[0] & 0xff
  buf[4] = rgb[1] & 0xff
  buf[5] = rgb[2] & 0xff
  buf[6] = 0x00
  buf[7] = Math.min(26, lightIds.length)
  for(let i = 0; i < lightIds.length && i < 26; i++){
    buf[8 + i] = lightIds[i] & 0xff
  }
  return buf
}

export function openAlienwareV4(path, hid){
  let handle = new hid.HID(path)
  let active = false

  function* sendFrame(colors){
    if(!Array.isArray(colors) || colors.length !== 4) throw Error('Invalid AlienFX v4 4-zone frame')
    yield handle.write(buildAlienwareV4Control(4)) // remove active
    yield handle.write(buildAlienwareV4Control(1)) // start new
    for(let z = 0; z < 4; z++){
      yield handle.write(buildAlienwareV4SetOneColor(colors[z], [z]))
    }
    yield handle.write(buildAlienwareV4Control(3)) // finish and play
    active = true
  }

  return reportDriver({
    send: sendFrame,
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
          const c = options.fallbackColor
          yield* sendFrame([c, c, c, c])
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

export function scanAlienware(hid){
  const list = hid.devices()
  const seen = new Set()
  const out = []

  for(const d of list.filter(matchesAlienwareV5)){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let probe
    try{ probe = new hid.HID(d.path) }catch{ continue }finally{ try{ probe?.close() }catch{} }
    const pidHex = d.productId.toString(16).toUpperCase().padStart(4, '0')
    out.push({
      id: randomUUID(),
      driver: 'alienware-v5',
      brand: 'Alienware',
      name: `Alienware / Darfon (0x${pidHex}) · 4 zones`,
      path: d.path,
      native: true,
      layout: '4',
      zoneCount: 4,
      minInterval: 40,
      keepAlive: 2500,
      points: alienware4ZonePoints,
      handoff: ALIENWARE_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId}
    })
  }

  for(const d of list.filter(matchesAlienwareV4)){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let probe
    try{ probe = new hid.HID(d.path) }catch{ continue }finally{ try{ probe?.close() }catch{} }
    const pidHex = d.productId.toString(16).toUpperCase().padStart(4, '0')
    out.push({
      id: randomUUID(),
      driver: 'alienware-v4',
      brand: 'Alienware',
      name: `Alienware / Dell G-Series (0x${pidHex}) · 4 zones`,
      path: d.path,
      native: true,
      layout: '4',
      zoneCount: 4,
      minInterval: 40,
      keepAlive: 2500,
      points: alienware4ZonePoints,
      handoff: ALIENWARE_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId}
    })
  }

  return out
}
