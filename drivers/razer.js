// Razer Blade Laptop USB HID RGB driver (90-byte Razer protocol with XOR checksum).
// Protocol adapted from:
//   - AmirMDEV/razer-lighting-switch (MIT) RazerHidClient.cs
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'
import {reportDriver} from './reports.js'

export const RAZER_VID = 0x1532

// Known Razer Blade laptop keyboard PIDs (Blade 14 / 15 / 16 / 17 / 18 / Stealth).
export const RAZER_BLADE_PIDS = new Set([
  0x0116, 0x011d, 0x020f, 0x0220, 0x0224, 0x0225, 0x022f, 0x0232,
  0x0233, 0x0239, 0x023a, 0x023b, 0x0240, 0x0245, 0x0246, 0x024a,
  0x024c, 0x024d, 0x0253, 0x0255, 0x0259, 0x025d, 0x0268, 0x026d,
  0x026e, 0x0270, 0x0276, 0x0279, 0x027a, 0x028a, 0x028b, 0x028c,
  0x029d, 0x029e, 0x029f, 0x02a0
])

export const razerSinglePoint = [[0.5, 0.5]]

export const RAZER_HANDOFF =
  'If Razer Synapse was managing lighting, reopen Synapse or Windows Dynamic Lighting to restore Chroma profiles.'

export function matchesRazerBlade(d){
  if(!d || d.vendorId !== RAZER_VID || !RAZER_BLADE_PIDS.has(d.productId)) return false
  // Razer control feature reports live on MI_02 / interface 2 (or vendor-defined usage page).
  const p = (d.path || '').toUpperCase()
  return p.includes('MI_02') || d.interface === 2
}

export function buildRazerStaticReport(rgb, transactionId = 0x03){
  if(!Array.isArray(rgb) || rgb.length !== 3 || !rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
    throw Error('Invalid Razer RGB color')
  }
  const body = Buffer.alloc(90)
  body[0] = 0x00 // Status: new command
  body[1] = transactionId & 0xff
  body[5] = 0x04 // Data size
  body[6] = 0x03 // Command class: LED/Matrix
  body[7] = 0x0a // Command ID: Set effect
  body[8] = 0x06 // Effect: Static
  body[9] = rgb[0]
  body[10] = rgb[1]
  body[11] = rgb[2]

  let checksum = 0
  for(let i = 2; i <= 87; i++) checksum ^= body[i]
  body[88] = checksum
  body[89] = 0x00

  return Buffer.concat([Buffer.from([0x00]), body]) // 91 bytes (Report ID 0 + 90-byte Razer body)
}

export function openRazerBlade(path, hid){
  let handle = new hid.HID(path)
  let active = false

  function* sendColor(rgb){
    const report = buildRazerStaticReport(rgb)
    yield handle.sendFeatureReport(report)
    try{ yield handle.getFeatureReport(0x00, 91) }catch{}
    active = true
  }

  return reportDriver({
    *send(colors){
      if(!Array.isArray(colors) || !colors.length) throw Error('Invalid Razer frame')
      yield* sendColor(colors[0])
    },
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(active && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
          yield* sendColor(options.fallbackColor)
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

export function scanRazerBlade(hid){
  const matches = hid.devices().filter(matchesRazerBlade)
  const seen = new Set()
  const out = []
  for(const d of matches){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let probe
    try{ probe = new hid.HID(d.path) }catch{ continue }finally{ try{ probe?.close() }catch{} }
    const pidHex = d.productId.toString(16).toUpperCase().padStart(4, '0')
    out.push({
      id: randomUUID(),
      driver: 'razer-blade',
      brand: 'Razer',
      name: `Razer Blade (0x${pidHex}) · 1 zone`,
      path: d.path,
      native: true,
      layout: '1',
      zoneCount: 1,
      minInterval: 45,
      keepAlive: 2500,
      points: razerSinglePoint,
      handoff: RAZER_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId}
    })
  }
  return out
}
