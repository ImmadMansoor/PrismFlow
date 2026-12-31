// ASUS ROG / Zephyrus / Strix / Flow / TUF USB HID Aura driver.
// Supports Single-Zone, 4-Zone MultiZone, and full 178-LED Per-Key Direct RGB!
// Protocol adapted from:
//   - seerge/g-helper (GPL-3.0) app/USB/AsusHid.cs and app/USB/Aura.cs
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'
import {reportDriver} from './reports.js'

export const ASUS_VID = 0x0b05
export const ASUS_AURA_REPORT_ID = 0x5d
export const ASUS_USAGE_PAGE = 0xff31
export const ASUS_PERKEY_LED_COUNT = 178
export const ASUS_PERKEY_KEYSET = 167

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

// 178-LED per-key normalized coordinates derived from G-Helper's 21-column x 7-row
// Strix/Scar LED index grid (indices 0..146 = keys, 167 = logo, 169..174 = lightbar).
export const asusPerKeyPoints = Array.from({length: ASUS_PERKEY_LED_COUNT}, (_, idx) => {
  if(idx < 147){
    const row = Math.floor(idx / 21)
    const col = idx % 21
    return [(col + 0.5) / 21, (row + 0.5) / 7]
  }
  if(idx >= 169 && idx <= 174){
    // Front lightbar L->R (174..169).
    return [(174 - idx + 0.5) / 6, 0.96]
  }
  return [0.5, 0.5]
})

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
  return d.usagePage === ASUS_USAGE_PAGE
}

export function buildAsusInitDirect(mode){
  // Per-key Strix uses [0x5D, 0xBC, 0], 4-zone/single-zone uses [0x5D, 0xBC, 1].
  return padPacket([ASUS_AURA_REPORT_ID, 0xbc, mode === 'perkey' ? 0x00 : 0x01], 64)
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
  const slots = [0, 1, 2, 3, 0, 0, 3, 3, 2, 1, 0, 0]
  for(let i = 0; i < slots.length; i++){
    const c = colors[slots[i]]
    buf[9 + i * 3] = c[0]
    buf[10 + i * 3] = c[1]
    buf[11 + i * 3] = c[2]
  }
  return buf
}

export function buildAsusDirectPerKeyPackets(colors){
  if(!Array.isArray(colors) || colors.length !== ASUS_PERKEY_LED_COUNT){
    throw Error('Invalid ASUS 178-LED per-key frame')
  }
  const keyBuf = Buffer.alloc(ASUS_PERKEY_LED_COUNT * 3)
  for(let i = 0; i < ASUS_PERKEY_LED_COUNT; i++){
    if(i === 168 || i === 175) continue
    keyBuf[i * 3] = colors[i][0] & 0xff
    keyBuf[i * 3 + 1] = colors[i][1] & 0xff
    keyBuf[i * 3 + 2] = colors[i][2] & 0xff
  }
  const packets = []
  const ledsPerPacket = 16
  for(let i = 0; i < ASUS_PERKEY_KEYSET; i += ledsPerPacket){
    const count = Math.min(ledsPerPacket, ASUS_PERKEY_KEYSET - i)
    const buf = Buffer.alloc(64)
    buf[0] = ASUS_AURA_REPORT_ID
    buf[1] = 0xbc
    buf[2] = 0x00
    buf[3] = 0x01
    buf[4] = 0x01
    buf[5] = 0x01
    buf[6] = i & 0xff
    buf[7] = count & 0xff
    keyBuf.copy(buf, 9, i * 3, (i + count) * 3)
    packets.push(buf)
  }
  // Final tail packet (LEDs 167..177: logo, lightbar, lid) with byte 4 = 0x04 commit.
  const tail = Buffer.alloc(64)
  tail[0] = ASUS_AURA_REPORT_ID
  tail[1] = 0xbc
  tail[2] = 0x00
  tail[3] = 0x01
  tail[4] = 0x04
  keyBuf.copy(tail, 9, ASUS_PERKEY_KEYSET * 3, ASUS_PERKEY_LED_COUNT * 3)
  packets.push(tail)
  return packets
}

export function buildAsusStaticMessage(rgb){
  const buf = Buffer.alloc(17)
  buf[0] = ASUS_AURA_REPORT_ID
  buf[1] = 0xb3
  buf[2] = 0x00
  buf[3] = 0x00
  buf[4] = rgb[0]
  buf[5] = rgb[1]
  buf[6] = rgb[2]
  buf[7] = 0xeb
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
      if(typeByte === 0x03) return 'perkey'
      if(typeByte === 0x02) return '4zone'
      return '1zone'
    }
  }catch{}
  return '1zone'
}

export function openAsusAura(path, hid, meta = {}){
  let handle = new hid.HID(path)
  const mode = meta.mode || (meta.zoneCount === 4 ? '4zone' : '1zone')
  let initialized = false
  let useStaticFallback = false

  function* sendFeature(buf){
    yield handle.sendFeatureReport(buf)
  }

  return reportDriver({
    *send(colors){
      if(!initialized){
        initialized = true
        try{
          yield* sendFeature(buildAsusInitDirect(mode))
        }catch{
          useStaticFallback = true
        }
      }
      if(useStaticFallback){
        const avg = colors[Math.floor(colors.length / 2)] || colors[0]
        yield* sendFeature(buildAsusStaticMessage(avg))
        yield* sendFeature(padPacket(AURA_MSG_SET, 17))
        return
      }
      try{
        if(mode === 'perkey' && colors.length === ASUS_PERKEY_LED_COUNT){
          for(const pkt of buildAsusDirectPerKeyPackets(colors)) yield* sendFeature(pkt)
        }else if(mode === '4zone' && colors.length === 4){
          yield* sendFeature(buildAsusDirect4Zone(colors))
        }else{
          yield* sendFeature(buildAsusDirectSingle(colors[0]))
        }
      }catch{
        useStaticFallback = true
        yield* sendFeature(buildAsusStaticMessage(colors[0]))
        yield* sendFeature(padPacket(AURA_MSG_SET, 17))
      }
    },
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3 &&
          options.fallbackColor.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
          yield* sendFeature(buildAsusStaticMessage(options.fallbackColor))
          yield* sendFeature(padPacket(AURA_MSG_SET, 17))
          yield* sendFeature(padPacket(AURA_MSG_APPLY, 17))
          fallbackApplied = true
        }
      }catch(e){
        released = false
        error = e.message
      }finally{
        const h = handle
        handle = null
        try{ yield h.close() }catch(e){ if(!error) error = e.message; released = false }
      }
      return {released, fallbackApplied, error}
    }
  })
}

export function scanAsusAura(hid){
  const matches = hid.devices().filter(matchesAsusAura)
  const seen = new Set()
  const out = []
  for(const d of matches){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let handle, mode = '1zone'
    try{
      handle = new hid.HID(d.path)
      mode = probeAsusBacklight(handle)
    }catch{
      continue
    }finally{
      try{ handle?.close() }catch{}
    }
    const pidHex = d.productId.toString(16).toUpperCase().padStart(4, '0')
    const isPerKey = mode === 'perkey'
    const isFour = mode === '4zone'
    out.push({
      id: randomUUID(),
      driver: 'asus-aura',
      brand: 'ASUS',
      name: `ASUS ROG / Aura (0x${pidHex}) · ${isPerKey ? 'Per-key (178 LEDs)' : isFour ? '4 zones' : '1 zone'}`,
      path: d.path,
      native: true,
      layout: isPerKey ? '0' : isFour ? '4' : '1',
      zoneCount: isPerKey ? 0 : isFour ? 4 : 1,
      minInterval: isPerKey ? 40 : 33,
      keepAlive: 2000,
      points: isPerKey ? asusPerKeyPoints : isFour ? asus4ZonePoints : asusSinglePoint,
      handoff: ASUS_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId, mode, zoneCount: isPerKey ? 0 : isFour ? 4 : 1}
    })
  }
  return out
}
