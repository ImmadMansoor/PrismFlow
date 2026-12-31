// Acer Predator / Nitro USB HID drivers:
//   1. ENE KB5130 4-zone RGB (0x0CF2:0x5130) — Helios Neo / Nitro 2025+
//   2. Chicony Per-Key RGB (0x04F2:0x0117 / 0x011A / 0x0119, Usage Page 0xFF02) — Predator Helios 16/18
// Protocol adapted from:
//   - aaronparayil/RaptorSense (GPL-3.0) EneKeyboard.cs, Ph16Keyboard.cs, KeyMap.cs
//   - Order52/truesense (MIT) cell-to-column/row layout
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'
import {reportDriver} from './reports.js'

export const ACER_ENE_VID = 0x0cf2
export const ACER_ENE_PID = 0x5130
export const ACER_PH16_VID = 0x04f2
export const ACER_PH16_PIDS = new Set([0x0117, 0x011a, 0x0119])
export const ACER_PH16_USAGE_PAGE = 0xff02

export const acer4ZonePoints = [
  [0.125, 0.5],
  [0.375, 0.5],
  [0.625, 0.5],
  [0.875, 0.5]
]

// Chicony PH16 128-cell per-key grid: cell = column * 6 + row (row 0 = bottom, row 5 = F-row).
export const acerPh16Points = Array.from({length: 128}, (_, cell) => {
  const col = Math.floor(cell / 6)
  const row = cell % 6
  return [
    Math.min(0.98, (col + 0.5) / 22),
    Math.max(0.02, 1 - (row + 0.5) / 6)
  ]
})

export const ACER_HANDOFF =
  'If PredatorSense or NitroSense was controlling lighting, reopen it to restore vendor effects.'

// --- Acer ENE KB5130 4-Zone (0CF2:5130) ---

export function matchesAcerEne(d){
  return Boolean(d && d.vendorId === ACER_ENE_VID && d.productId === ACER_ENE_PID)
}

export function parseAcerEneTargets(report){
  if(!report || report.length < 2 || report[0] !== 0xa1 || report[1] > report.length - 2) return []
  return Array.from(report.slice(2, 2 + report[1]))
}

export function parseAcerEneCapabilities(target, report){
  if(!report || report.length < 9 || report[0] !== 0xa3 || report[1] !== target || report[4] === 0 || report[4] > 16){
    return null
  }
  const modes = (report[5] | (report[6] << 8) | (report[7] << 16) | (report[8] << 24)) >>> 0
  return {target, zones: report[4], modes}
}

export function buildAcerEneStaticReport(zoneMask, rgb, brightness = 100){
  return Buffer.from([
    0xa4, // LightingReport
    0x21, // Keyboard target
    0x02, // StaticMode
    Math.max(0, Math.min(100, brightness | 0)),
    0x00, 0x00,
    rgb[0] & 0xff, rgb[1] & 0xff, rgb[2] & 0xff,
    zoneMask & 0xff,
    0x00
  ])
}

export function openAcerEne(path, hid){
  let handle = new hid.HID(path)
  let active = false

  return reportDriver({
    *send(colors){
      if(!Array.isArray(colors) || colors.length !== 4) throw Error('Invalid Acer ENE frame')
      for(let z = 0; z < 4; z++){
        yield handle.sendFeatureReport(buildAcerEneStaticReport(1 << z, colors[z], 100))
      }
      active = true
    },
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
          yield handle.sendFeatureReport(buildAcerEneStaticReport(0x0f, options.fallbackColor, 100))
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

// --- Acer Predator Helios 16/18 Chicony Per-Key (04F2:0117 / 011A / 0119) ---

export function matchesAcerPh16(d){
  return Boolean(d && d.vendorId === ACER_PH16_VID && ACER_PH16_PIDS.has(d.productId) &&
    d.usagePage === ACER_PH16_USAGE_PAGE)
}

export function buildPh16Packet(...seven){
  const p = Buffer.alloc(8)
  let sum = 0
  for(let i = 0; i < 7 && i < seven.length; i++){
    p[i] = seven[i] & 0xff
    sum += p[i]
  }
  p[7] = (0xff - sum) & 0xff
  return p
}

export const PH16_QUERY = Buffer.from([0x88, 0, 0, 0, 0, 0, 0, 0x77])
export const PH16_BEGIN_FRAME = Buffer.from([0x12, 0, 0, 0x08, 0, 0, 0, 0xe5])
export const PH16_BEGIN_EFFECT = Buffer.from([0xb1, 0, 0, 0, 0, 0, 0, 0x4e])

export function buildPh16FrameChunks(colors){
  if(!Array.isArray(colors) || colors.length !== 128) throw Error('Invalid Acer PH16 per-key frame')
  const data = Buffer.alloc(128 * 4)
  for(let c = 0; c < 128; c++){
    data[c * 4 + 1] = colors[c][0] & 0xff
    data[c * 4 + 2] = colors[c][1] & 0xff
    data[c * 4 + 3] = colors[c][2] & 0xff
  }
  const chunks = []
  for(let i = 0; i < 8; i++){
    // Prepend report ID 0x00 for node-hid write() on Windows.
    chunks.push(Buffer.concat([Buffer.from([0x00]), data.subarray(i * 64, (i + 1) * 64)]))
  }
  return chunks
}

export function openAcerPh16(path, hid){
  let handle = new hid.HID(path)
  let active = false

  function* sendFeature(pkt){
    yield handle.sendFeatureReport([0x00, ...pkt])
  }

  return reportDriver({
    *send(colors){
      const chunks = buildPh16FrameChunks(colors)
      yield* sendFeature(PH16_QUERY)
      try{ yield handle.getFeatureReport(0x00, 9) }catch{}
      yield* sendFeature(PH16_BEGIN_FRAME)
      for(const chunk of chunks) yield handle.write(chunk)
      yield* sendFeature(buildPh16Packet(0x08, 0x02, 0x33, 0x05, 50, 0x08, 0x01))
      active = true
    },
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
          const [r, g, b] = options.fallbackColor
          yield* sendFeature(PH16_BEGIN_EFFECT)
          yield* sendFeature(buildPh16Packet(0x14, 0, 0, r, g, b, 0))
          yield* sendFeature(buildPh16Packet(0x08, 0x02, 0x01, 7, 50, 0x01, 0x01))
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

export function scanAcer(hid){
  const list = hid.devices()
  const seen = new Set()
  const out = []

  for(const d of list.filter(matchesAcerEne)){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let handle
    try{
      handle = new hid.HID(d.path)
      const targets = parseAcerEneTargets(Buffer.from(handle.getFeatureReport(0xa1, 11)))
      if(!targets.includes(0x21)) continue
      handle.sendFeatureReport([0xa2, 0x21])
      const caps = parseAcerEneCapabilities(0x21, Buffer.from(handle.getFeatureReport(0xa3, 9)))
      if(!caps || caps.zones !== 4) continue
      out.push({
        id: randomUUID(),
        driver: 'acer-ene-4zone',
        brand: 'Acer',
        name: 'Acer Predator / Nitro (ENE) · 4 zones',
        path: d.path,
        native: true,
        layout: '4',
        zoneCount: 4,
        minInterval: 33,
        keepAlive: 2500,
        points: acer4ZonePoints,
        handoff: ACER_HANDOFF,
        meta: {vendorId: d.vendorId, productId: d.productId}
      })
    }catch{
      continue
    }finally{
      try{ handle?.close() }catch{}
    }
  }

  for(const d of list.filter(matchesAcerPh16)){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let probe
    try{ probe = new hid.HID(d.path) }catch{ continue }finally{ try{ probe?.close() }catch{} }
    const pidHex = d.productId.toString(16).toUpperCase().padStart(4, '0')
    out.push({
      id: randomUUID(),
      driver: 'acer-ph16-perkey',
      brand: 'Acer',
      name: `Acer Predator Helios (0x${pidHex}) · Per-key`,
      path: d.path,
      native: true,
      layout: '0',
      zoneCount: 0,
      minInterval: 33,
      keepAlive: 2500,
      points: acerPh16Points,
      handoff: ACER_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId}
    })
  }

  return out
}
