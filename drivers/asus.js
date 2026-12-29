// ASUS ROG / Zephyrus / Strix / Flow / TUF USB HID Aura driver.
// Protocol adapted from:
//   - seerge/g-helper (GPL-3.0) app/USB/AsusHid.cs and app/USB/Aura.cs
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'

export const ASUS_VID = 0x0b05
export const ASUS_AURA_REPORT_ID = 0x5d
export const ASUS_USAGE_PAGE = 0xff31

// Verified ASUS ROG / Strix / Zephyrus / Flow / TUF keyboard Aura PIDs from G-Helper.
export const ASUS_AURA_PIDS = new Set([
  0x1a30, 0x1854, 0x1869, 0x1866, 0x19b6, 0x1822, 0x1837, 0x184a,
  0x183d, 0x8502, 0x1807, 0x17e0, 0x1abe, 0x1b4c, 0x1b6e, 0x1b2c,
  0x8854, 0x1ce7, 0x1ce6, 0x1bf2, 0x1bf3, 0x1cd7, 0x1cd8, 0x4b42
])

export const asus4ZonePoints = [
  [0.125, 0.5],
  [0.375, 0.5],
  [0.625, 0.5],
  [0.875, 0.5]
]
export const asusSinglePoint = [[0.5, 0.5]]

export const ASUS_HANDOFF =
  'If Armoury Crate or G-Helper was managing lighting, switch modes there or press Fn+F4 to restore built-in Aura effects.'

const AURA_PRIMER_1 = [ASUS_AURA_REPORT_ID, 0xb9]
const AURA_PRIMER_2 = [ASUS_AURA_REPORT_ID, ...Buffer.from('ASUS Tech.Inc.', 'ascii')]
const AURA_QUERY = [ASUS_AURA_REPORT_ID, 0x05, 0x20, 0x31, 0x00, 0x20]
const AURA_MSG_SET = [ASUS_AURA_REPORT_ID, 0xb5, 0, 0, 0]
const AURA_MSG_APPLY = [ASUS_AURA_REPORT_ID, 0xb4]

function padPacket(bytes, len = 64){
  const out = Buffer.alloc(len)
  Buffer.from(bytes).copy(out, 0, 0, Math.min(bytes.length, len))
  return out
}

export function matchesAsusAura(d){
  if(!d || d.vendorId !== ASUS_VID || !ASUS_AURA_PIDS.has(d.productId)) return false
  // ASUS Aura HID control collection uses Vendor-Defined Usage Page 0xFF31 (usage 0x0079/0x0076/0x0080).
  return d.usagePage === ASUS_USAGE_PAGE
}

export function buildAsusInitDirect(zoneCount){
  return padPacket([ASUS_AURA_REPORT_ID, 0xbc, zoneCount > 1 ? 0x01 : 0x01], 64)
}

export function buildAsusDirectSingle(rgb){
  if(!Array.isArray(rgb) || rgb.length !== 3 || !rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
    throw Error('Invalid ASUS single-zone RGB')
  }
  const buf = Buffer.alloc(64)
  buf[0] = ASUS_AURA_REPORT_ID
  buf[1] = 0xbc
  buf[2] = 0x01
  buf[3] = 0x01
  buf[9] = rgb[0]
  buf[10] = rgb[1]
  buf[11] = rgb[2]
  return buf
}

export function buildAsusDirect4Zone(colors){
  if(!Array.isArray(colors) || colors.length !== 4 ||
    !colors.every(c => Array.isArray(c) && c.length === 3 && c.every(v => Number.isInteger(v) && v >= 0 && v <= 255))){
    throw Error('Invalid ASUS 4-zone RGB')
  }
  const buf = Buffer.alloc(64)
  buf[0] = ASUS_AURA_REPORT_ID
  buf[1] = 0xbc
  buf[2] = 0x00
  buf[3] = 0x01
  buf[4] = 0x04
  // Zone order: Z1, Z2, Z3, Z4, NA, NA, plus lightbar mirrored from outer zones.
  const slots = [0, 1, 2, 3, 0, 0, 3, 3, 2, 1, 0, 0]
  for(let i = 0; i < slots.length; i++){
    const c = colors[slots[i]]
    buf[9 + i * 3] = c[0]
    buf[10 + i * 3] = c[1]
    buf[11 + i * 3] = c[2]
  }
  return buf
}

export function buildAsusStaticMessage(rgb){
  const buf = Buffer.alloc(17)
  buf[0] = ASUS_AURA_REPORT_ID
  buf[1] = 0xb3
  buf[2] = 0x00
  buf[3] = 0x00 // AuraStatic
  buf[4] = rgb[0]
  buf[5] = rgb[1]
  buf[6] = rgb[2]
  buf[7] = 0xeb // Normal speed
  buf[8] = 0x00
  buf[9] = (rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0) ? 0xff : 0x00
  buf[10] = rgb[0]
  buf[11] = rgb[1]
  buf[12] = rgb[2]
  return buf
}

function probeAsusBacklight(handle){
  try{
    handle.write([...padPacket(AURA_PRIMER_1, 64)])
    handle.write([...padPacket(AURA_PRIMER_2, 64)])
    handle.write([...padPacket(AURA_QUERY, 64)])
    const res = Buffer.from(handle.getFeatureReport(ASUS_AURA_REPORT_ID, 64))
    if(res.length >= 10 && res[0] === AURA_QUERY[0] && res[1] === AURA_QUERY[1] &&
      res[2] === AURA_QUERY[2] && res[3] === AURA_QUERY[3]){
      const typeByte = res[9]
      if(typeByte === 0x02) return 4 // MultiZone (Strix 4-zone)
      if(typeByte === 0x03) return 4 // PerKey hardware driven cleanly via 4-zone direct until full keymap is added
      return 1 // SingleZone (Zephyrus / Flow / TUF)
    }
  }catch{
    // Some ASUS models do not reply to AuraProbe; default safely to 1-zone direct/static.
  }
  return 1
}

export function openAsusAura(path, hid, meta = {}){
  let handle = new hid.HID(path)
  const zoneCount = meta.zoneCount === 4 ? 4 : 1
  let initialized = false
  let useStaticFallback = false

  function sendFeature(buf){
    handle.sendFeatureReport([...buf])
  }

  return {
    send(colors){
      if(!initialized){
        initialized = true
        try{
          sendFeature(buildAsusInitDirect(zoneCount))
        }catch{
          useStaticFallback = true
        }
      }
      if(useStaticFallback){
        const avg = colors.length === 1 ? colors[0] : colors[Math.floor(colors.length / 2)]
        sendFeature(buildAsusStaticMessage(avg))
        sendFeature(padPacket(AURA_MSG_SET, 17))
        return
      }
      try{
        if(zoneCount === 4 && colors.length === 4){
          sendFeature(buildAsusDirect4Zone(colors))
        }else{
          sendFeature(buildAsusDirectSingle(colors[0]))
        }
      }catch{
        useStaticFallback = true
        sendFeature(buildAsusStaticMessage(colors[0]))
        sendFeature(padPacket(AURA_MSG_SET, 17))
      }
    },
    close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3 &&
          options.fallbackColor.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
          sendFeature(buildAsusStaticMessage(options.fallbackColor))
          sendFeature(padPacket(AURA_MSG_SET, 17))
          sendFeature(padPacket(AURA_MSG_APPLY, 17))
          fallbackApplied = true
        }
      }catch(e){
        released = false
        error = e.message
      }finally{
        const h = handle
        handle = null
        try{ h.close() }catch(e){ if(!error) error = e.message; released = false }
      }
      return {released, fallbackApplied, error}
    }
  }
}

export function scanAsusAura(hid){
  const matches = hid.devices().filter(matchesAsusAura)
  const seen = new Set()
  const out = []
  for(const d of matches){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let handle, zoneCount = 1
    try{
      handle = new hid.HID(d.path)
      zoneCount = probeAsusBacklight(handle)
    }catch{
      continue
    }finally{
      try{ handle?.close() }catch{}
    }
    const pidHex = d.productId.toString(16).toUpperCase().padStart(4, '0')
    out.push({
      id: randomUUID(),
      driver: 'asus-aura',
      brand: 'ASUS',
      name: `ASUS ROG / Aura (0x${pidHex}) · ${zoneCount === 4 ? '4 zones' : '1 zone'}`,
      path: d.path,
      native: true,
      layout: zoneCount === 4 ? '4' : '1',
      zoneCount,
      minInterval: 33,
      keepAlive: 2000,
      points: zoneCount === 4 ? asus4ZonePoints : asusSinglePoint,
      handoff: ASUS_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId, zoneCount}
    })
  }
  return out
}
