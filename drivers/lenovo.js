// Lenovo Legion / IdeaPad Gaming / LOQ RGB HID drivers:
//   1. 4-Zone RGB (ITE 0x048D:0xC9xx, Usage Page 0xFF89, 33-byte Report 0xCC)
//      — Legion 5, Legion 5 Pro (4-zone), Legion Slim 5, LOQ, IdeaPad Gaming
//   2. Spectrum Per-Key RGB (ITE 0x048D:0xC9xx, 960-byte Report 0x07 Aurora Sync)
//      — Legion 5 Pro / Pro 5i (Per-Key), Legion 7, Slim 7, Legion Pro 7, Legion 9i
//
// Protocols adapted from:
//   - 4JX/L5P-Keyboard-RGB (GPL-3.0)
//   - BartoszCichecki/LenovoLegionToolkit (GPL-3.0)
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'
import {reportDriver,runReports} from './reports.js'

export const LENOVO_VID = 0x048d
export const LENOVO_USAGE_PAGE = 0xff89
export const LENOVO_USAGE_4ZONE = 0x00cc
export const LENOVO_SPECTRUM_REPORT_ID = 0x07
export const LENOVO_SPECTRUM_SIZE = 960

// Known ITE 8295/8297/829x RGB controller PIDs (2020–2024+ Legion, Pro, LOQ, IdeaPad Gaming).
// Any 0xC9xx PID matching Usage Page 0xFF89 is also eligible for safe read-only probing.
export const LENOVO_KNOWN_PIDS = new Set([
  0xc955, // 2020 Legion 5
  0xc963, // 2021 IdeaPad Gaming
  0xc965, // 2021 Legion 5 / 5 Pro
  0xc973, // 2022 IdeaPad Gaming
  0xc975, // 2022 Legion 5 / 5 Pro
  0xc983, // 2023 LOQ
  0xc984, // 2023 Legion Slim / 5
  0xc985, // 2023 Legion Pro 5
  0xc993, // 2024 LOQ
  0xc994, // 2024 Legion 5
  0xc995  // 2024 Legion Pro 5
])

export const lenovoPoints = [
  [0.125, 0.5],
  [0.375, 0.5],
  [0.625, 0.5],
  [0.875, 0.5]
]

export const LENOVO_HANDOFF =
  'Close Lenovo Vantage / Legion Space lighting if it overrides PrismFlow. Press Fn+Space or reopen Lenovo Vantage to restore built-in profiles.'

function isLenovoIteController(d){
  if(!d || d.vendorId !== LENOVO_VID) return false
  return LENOVO_KNOWN_PIDS.has(d.productId) || ((d.productId & 0xff00) === 0xc900)
}

export function matchesLenovo4Zone(d){
  if(!isLenovoIteController(d)) return false
  // Dedicated 4-zone RGB collection (Usage Page 0xFF89, Usage 0x00CC).
  return d.usagePage === LENOVO_USAGE_PAGE && d.usage === LENOVO_USAGE_4ZONE
}

export function matchesLenovoSpectrumCandidate(d){
  if(!isLenovoIteController(d)) return false
  // Spectrum controllers live on vendor-defined HID usage pages (>= 0xFF00), never standard keyboard (0x01).
  return d.usagePage >= 0xff00 && d.usage !== LENOVO_USAGE_4ZONE
}

export function describeLenovoDevice(d, suffix = '4 zones'){
  const pidHex = d.productId.toString(16).toUpperCase().padStart(4, '0')
  const modelHint = ({
    0xc955: 'Legion (2020)',
    0xc963: 'IdeaPad Gaming (2021)',
    0xc965: 'Legion 5 / 5 Pro (2021)',
    0xc973: 'IdeaPad Gaming (2022)',
    0xc975: 'Legion 5 / 5 Pro (2022)',
    0xc983: 'LOQ (2023)',
    0xc984: 'Legion 5 (2023)',
    0xc985: 'Legion Pro 5 (2023)',
    0xc993: 'LOQ (2024)',
    0xc994: 'Legion 5 (2024)',
    0xc995: 'Legion Pro 5 (2024)'
  })[d.productId] || `Legion / LOQ (0x${pidHex})`
  return `Lenovo ${modelHint} · ${suffix}`
}

// --- 1. Lenovo 4-Zone RGB (Report 0xCC, 33 bytes) ---

export function buildLenovo4ZoneReport(colors, {effect = 0x01, speed = 0x01, brightness = 0x02} = {}){
  if(!Array.isArray(colors) || colors.length !== 4 ||
    !colors.every(c => Array.isArray(c) && c.length === 3 && c.every(v => Number.isInteger(v) && v >= 0 && v <= 255))){
    throw Error('Invalid Lenovo 4-zone frame')
  }
  const report = Buffer.alloc(33)
  report[0] = 0xcc
  report[1] = 0x16
  report[2] = effect & 0xff // 0x01 = Static (Direct per-zone RGB), 0x03 = Breath, 0x04 = Wave, 0x06 = Smooth
  report[3] = Math.max(1, Math.min(4, speed | 0))
  const allDark = colors.every(([r, g, b]) => r === 0 && g === 0 && b === 0)
  report[4] = allDark ? 0x00 : Math.max(1, Math.min(2, brightness | 0))
  for(let i = 0; i < 4; i++){
    report[5 + i * 3] = colors[i][0]
    report[6 + i * 3] = colors[i][1]
    report[7 + i * 3] = colors[i][2]
  }
  return report
}

export function openLenovo4Zone(path, hid){
  let handle = new hid.HID(path)
  let active = false

  function* write(report){
    const written = yield handle.sendFeatureReport([...report])
    if(written < 33) throw Error('Incomplete Lenovo 4-zone lighting report')
  }

  return reportDriver({
    *send(colors){
      yield* write(buildLenovo4ZoneReport(colors, {effect: 0x01, speed: 0x01, brightness: 0x02}))
      active = true
    },
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3 &&
          options.fallbackColor.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
          const c = options.fallbackColor
          yield* write(buildLenovo4ZoneReport([c, c, c, c], {effect: 0x01, speed: 0x01, brightness: 0x02}))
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

// --- 2. Lenovo Spectrum Per-Key RGB (Report 0x07, 960 bytes) ---

export const SPECTRUM_OP = {
  COMPATIBILITY: 0xd1,
  KEY_COUNT: 0xc4,
  KEY_PAGE: 0xc5,
  PROFILE: 0xca,
  AURORA_START_STOP: 0xd0,
  AURORA_SEND_BITMAP: 0xa1
}

export function buildSpectrumRequest(opType, payload = []){
  const buf = Buffer.alloc(LENOVO_SPECTRUM_SIZE)
  buf[0] = LENOVO_SPECTRUM_REPORT_ID // Head = 7
  buf[1] = opType & 0xff
  buf[2] = 0xc0 // Size = 0xC0
  buf[3] = 0x03 // Tail = 3
  for(let i = 0; i < payload.length && i + 4 < LENOVO_SPECTRUM_SIZE; i++){
    buf[4 + i] = payload[i] & 0xff
  }
  return buf
}

export function buildSpectrumAuroraStartStop(start, profile = 1){
  return buildSpectrumRequest(SPECTRUM_OP.AURORA_START_STOP, [start ? 1 : 2, profile & 0xff])
}

export function buildSpectrumAuroraBitmap(keyCodes, colors, extraKeyCodes = []){
  if(!Array.isArray(keyCodes) || !Array.isArray(colors) || keyCodes.length !== colors.length){
    throw Error('Invalid Lenovo Spectrum per-key frame')
  }
  const buf = Buffer.alloc(LENOVO_SPECTRUM_SIZE)
  buf[0] = LENOVO_SPECTRUM_REPORT_ID
  buf[1] = SPECTRUM_OP.AURORA_SEND_BITMAP
  buf[2] = 0xc0
  buf[3] = 0x03
  let offset = 4
  let sumR = 0, sumG = 0, sumB = 0
  const maxItems = Math.floor((LENOVO_SPECTRUM_SIZE - 4) / 5)
  let written = 0
  for(let i = 0; i < keyCodes.length && written < maxItems; i++){
    const [r, g, b] = colors[i]
    buf.writeUInt16LE(keyCodes[i] & 0xffff, offset)
    buf[offset + 2] = r & 0xff
    buf[offset + 3] = g & 0xff
    buf[offset + 4] = b & 0xff
    offset += 5
    written++
    sumR += r; sumG += g; sumB += b
  }
  // Light secondary chassis / logo zones with the average keyboard color (note Lenovo Spectrum secondary uses R,B,G).
  if(extraKeyCodes.length && written > 0){
    const avgR = Math.round(sumR / written)
    const avgG = Math.round(sumG / written)
    const avgB = Math.round(sumB / written)
    for(const code of extraKeyCodes){
      if(written >= maxItems) break
      buf.writeUInt16LE(code & 0xffff, offset)
      buf[offset + 2] = avgR
      buf[offset + 3] = avgB
      buf[offset + 4] = avgG
      offset += 5
      written++
    }
  }
  return buf
}

function spectrumQuery(handle, req){
  return runReports(queryReports(handle, req))
}

function* queryReports(handle, req){
  yield handle.sendFeatureReport(req)
  const report = Buffer.from(yield handle.getFeatureReport(LENOVO_SPECTRUM_REPORT_ID, LENOVO_SPECTRUM_SIZE))
  if(report[0] !== LENOVO_SPECTRUM_REPORT_ID || report[1] !== req[1]) throw Error('Unexpected Lenovo Spectrum response')
  return report
}

export function probeLenovoSpectrum(handle){
  try{
    const compat = spectrumQuery(handle, buildSpectrumRequest(SPECTRUM_OP.COMPATIBILITY))
    if(compat.length < 5 || compat[4] !== 0){
      return null
    }
    const countRes = spectrumQuery(handle, buildSpectrumRequest(SPECTRUM_OP.KEY_COUNT, [7]))
    const height = countRes[5]
    const width = countRes[6]
    if(!width || !height || width > 32 || height > 16) return null

    const keyCodes = []
    const points = []
    for(let y = 0; y < height; y++){
      const page = spectrumQuery(handle, buildSpectrumRequest(SPECTRUM_OP.KEY_PAGE, [7, y]))
      for(let x = 0; x < width; x++){
        const off = 6 + x * 3
        if(off + 3 > page.length) return null
        const keyCode = page.readUInt16LE(off + 1)
        if(keyCode > 0){
          keyCodes.push(keyCode)
          points.push([(x + 0.5) / width, (y + 0.5) / height])
        }
      }
    }
    if(!keyCodes.length || 4 + 5 * keyCodes.length > LENOVO_SPECTRUM_SIZE) return null

    const extraKeyCodes = []
    try{
      const sec = spectrumQuery(handle, buildSpectrumRequest(SPECTRUM_OP.KEY_PAGE, [8, 0]))
      for(let x = 0; x < width; x++){
        const off = 6 + x * 3
        if(off + 3 > sec.length) break
        const keyCode = sec.readUInt16LE(off + 1)
        if(keyCode > 0) extraKeyCodes.push(keyCode)
      }
    }catch{}

    let profile = 1
    try{
      const profRes = spectrumQuery(handle, buildSpectrumRequest(SPECTRUM_OP.PROFILE))
      if(profRes.length >= 5 && profRes[4] >= 1 && profRes[4] <= 6) profile = profRes[4]
    }catch{}

    return {width, height, keyCodes, extraKeyCodes, points, profile}
  }catch{
    return null
  }
}

export function openLenovoSpectrum(path, hid, meta = {}){
  let handle = new hid.HID(path)
  const keyCodes = meta.keyCodes || []
  const extraKeyCodes = meta.extraKeyCodes || []
  let profile = meta.profile || 1
  let active = false

  return reportDriver({
    *send(colors){
      if(!active){
        try{
          const profRes = yield* queryReports(handle, buildSpectrumRequest(SPECTRUM_OP.PROFILE))
          if(profRes.length >= 5 && profRes[4] >= 1 && profRes[4] <= 6) profile = profRes[4]
        }catch{}
        yield handle.sendFeatureReport(buildSpectrumAuroraStartStop(true, profile))
        active = true
      }
      const pkt = buildSpectrumAuroraBitmap(keyCodes, colors, extraKeyCodes)
      yield handle.sendFeatureReport(pkt)
    },
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = !active, fallbackApplied = false, error = null
      try{
        if(active){
          if(Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
            const solid = keyCodes.map(() => options.fallbackColor)
            try{
              yield handle.sendFeatureReport(buildSpectrumAuroraBitmap(keyCodes, solid, extraKeyCodes))
              fallbackApplied = true
            }catch(e){ error = e.message }
          }
          yield handle.sendFeatureReport(buildSpectrumAuroraStartStop(false, profile))
          released = true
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

export function scanLenovo(hid){
  const list = hid.devices()
  const seen = new Set()
  const out = []

  // 1. Check for Lenovo Spectrum Per-Key RGB (Legion Pro 5i / 5 Pro Per-Key / Legion 7 / Slim 7 / 9i).
  for(const d of list.filter(matchesLenovoSpectrumCandidate)){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let handle
    try{
      handle = new hid.HID(d.path)
      const spec = probeLenovoSpectrum(handle)
      if(!spec) continue
      out.push({
        id: randomUUID(),
        driver: 'lenovo-spectrum',
        brand: 'Lenovo',
        name: describeLenovoDevice(d, `Spectrum Per-Key (${spec.keyCodes.length} keys)`),
        path: d.path,
        native: true,
        layout: '0',
        zoneCount: 0,
        minInterval: 45,
        keepAlive: 2000,
        points: spec.points,
        handoff: LENOVO_HANDOFF,
        meta: {
          vendorId: d.vendorId,
          productId: d.productId,
          keyCodes: spec.keyCodes,
          extraKeyCodes: spec.extraKeyCodes,
          profile: spec.profile
        }
      })
    }catch{
      continue
    }finally{
      try{ handle?.close() }catch{}
    }
  }

  // 2. Check for Lenovo 4-Zone RGB (Legion 5 / 5 Pro 4-Zone / Slim 5 / LOQ / IdeaPad Gaming).
  for(const d of list.filter(matchesLenovo4Zone)){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let probe
    try{
      probe = new hid.HID(d.path)
    }catch{
      continue
    }finally{
      try{ probe?.close() }catch{}
    }
    out.push({
      id: randomUUID(),
      driver: 'lenovo-4zone',
      brand: 'Lenovo',
      name: describeLenovoDevice(d, '4 zones'),
      path: d.path,
      native: true,
      layout: '4',
      zoneCount: 4,
      minInterval: 33,
      keepAlive: 2000,
      points: lenovoPoints,
      handoff: LENOVO_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId}
    })
  }

  return out
}

// Backward-compatible alias.
export const scanLenovo4Zone = scanLenovo
