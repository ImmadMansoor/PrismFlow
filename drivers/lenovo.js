// Lenovo Legion / IdeaPad Gaming / LOQ 4-Zone RGB HID driver.
// Protocol adapted from:
//   - 4JX/L5P-Keyboard-RGB (GPL-3.0)
//   - BartoszCichecki/LenovoLegionToolkit (GPL-3.0)
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'

export const LENOVO_VID = 0x048d
export const LENOVO_USAGE_PAGE = 0xff89
export const LENOVO_USAGE = 0x00cc

// Known ITE 8295/8297/829x 4-zone RGB controller PIDs (2020–2024+ Legion, Pro, LOQ, IdeaPad Gaming).
// Unknown 0xC9xx PIDs matching usagePage 0xFF89 + usage 0x00CC are also accepted safely.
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
  'If Lenovo Vantage or Legion Toolkit was controlling lighting, reopen it (or press Fn+Space) to restore built-in profiles.'

export function matchesLenovo4Zone(d){
  if(!d || d.vendorId !== LENOVO_VID) return false
  const pidMatch = LENOVO_KNOWN_PIDS.has(d.productId) || ((d.productId & 0xff00) === 0xc900)
  if(!pidMatch) return false
  // Require the dedicated RGB HID collection (Usage Page 0xFF89, Usage 0x00CC) so we never touch standard keyboard/consumer interfaces.
  return d.usagePage === LENOVO_USAGE_PAGE && d.usage === LENOVO_USAGE
}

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

export function describeLenovoDevice(d){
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
  return `Lenovo ${modelHint} · 4 zones`
}

export function openLenovo4Zone(path, hid){
  let handle = new hid.HID(path)
  let active = false

  function write(report){
    const written = handle.sendFeatureReport([...report])
    if(written < 33) throw Error('Incomplete Lenovo 4-zone lighting report')
  }

  return {
    send(colors){
      write(buildLenovo4ZoneReport(colors, {effect: 0x01, speed: 0x01, brightness: 0x02}))
      active = true
    },
    close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3 &&
          options.fallbackColor.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
          const c = options.fallbackColor
          write(buildLenovo4ZoneReport([c, c, c, c], {effect: 0x01, speed: 0x01, brightness: 0x02}))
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

export function scanLenovo4Zone(hid){
  const matches = hid.devices().filter(matchesLenovo4Zone)
  const seen = new Set()
  const out = []
  for(const d of matches){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    // Verify we can open the HID handle cleanly without mutating lighting state during scan.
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
      name: describeLenovoDevice(d),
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
