// ITE 8291r3 Per-Key RGB HID driver (6 rows x 21 columns = 126 LEDs).
// Covers TongFang, XMG, Eluktronics, Gigabyte, Tuxedo, CyberPowerPC, System76,
// Maingear, Monster, Schenker, and Avell laptops using ITE 0x048D:0x6004/6006/600B/CE00.
//
// Protocol adapted from:
//   - v4n6/itectl (MIT) pkg/ite8291/control.go & pkg/ite8291/device.go
// See NOTICES.md for full upstream license notices.

import {randomUUID} from 'node:crypto'
import {reportDriver} from './reports.js'

export const ITE8291_VID = 0x048d
export const ITE8291_PIDS = new Set([0x6004, 0x6006, 0x6008, 0x600b, 0xce00])
export const ITE8291_ROWS = 6
export const ITE8291_COLS = 21
export const ITE8291_LEDS = ITE8291_ROWS * ITE8291_COLS

// Row 0 = bottom row (Ctrl/Space), row 5 = top F-row.
export const ite8291Points = Array.from({length: ITE8291_LEDS}, (_, idx) => {
  const row = Math.floor(idx / ITE8291_COLS)
  const col = idx % ITE8291_COLS
  return [
    (col + 0.5) / ITE8291_COLS,
    1 - (row + 0.5) / ITE8291_ROWS
  ]
})

export const ITE8291_HANDOFF =
  'If Control Center / XMG Control Center / Tuxedo Control Center was managing lighting, reopen it to restore vendor effects.'

export function matchesIte8291(d){
  if(!d || d.vendorId !== ITE8291_VID || !ITE8291_PIDS.has(d.productId)) return false
  // Control interface uses a vendor-defined HID usage page (>= 0xFF00), never the standard typing interface.
  return d.usagePage >= 0xff00
}

export function buildIte8291Control(bytes){
  // Prepend report ID 0x00 + 8-byte control payload for node-hid sendFeatureReport.
  const buf = Buffer.alloc(9)
  buf[0] = 0x00
  for(let i = 0; i < bytes.length && i < 8; i++){
    buf[1 + i] = bytes[i] & 0xff
  }
  return buf
}

export function buildIte8291UserMode(brightness = 50, save = false){
  const br = Math.max(0, Math.min(50, brightness | 0))
  return buildIte8291Control([0x08, 0x02, 0x33, 0x00, br, 0x00, 0x00, save ? 1 : 0])
}

export function buildIte8291RowIndex(row){
  return buildIte8291Control([0x16, 0x00, row & 0xff])
}

export function buildIte8291RowBuffer(rowColors){
  if(!Array.isArray(rowColors) || rowColors.length !== ITE8291_COLS){
    throw Error('Invalid ITE8291 row length')
  }
  // Report ID 0x00 + 65-byte row payload: [0, B[0..20], G[0..20], R[0..20], 0].
  const buf = Buffer.alloc(1 + 3 * ITE8291_COLS + 2)
  const blueOff = 1 + 1
  const greenOff = blueOff + ITE8291_COLS
  const redOff = greenOff + ITE8291_COLS
  for(let c = 0; c < ITE8291_COLS; c++){
    const [r, g, b] = rowColors[c]
    buf[blueOff + c] = b & 0xff
    buf[greenOff + c] = g & 0xff
    buf[redOff + c] = r & 0xff
  }
  return buf
}

export function openIte8291(path, hid){
  let handle = new hid.HID(path)
  let initialized = false

  function* writeFrame(colors){
    if(!Array.isArray(colors) || colors.length !== ITE8291_LEDS){
      throw Error('Invalid ITE8291 per-key frame')
    }
    if(!initialized){
      yield handle.sendFeatureReport(buildIte8291UserMode(50, false))
      initialized = true
    }
    for(let row = 0; row < ITE8291_ROWS; row++){
      yield handle.sendFeatureReport(buildIte8291RowIndex(row))
      const slice = colors.slice(row * ITE8291_COLS, (row + 1) * ITE8291_COLS)
      yield handle.write(buildIte8291RowBuffer(slice))
    }
  }

  return reportDriver({
    send: writeFrame,
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = true, fallbackApplied = false, error = null
      try{
        if(initialized && Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3){
          const solid = Array.from({length: ITE8291_LEDS}, () => options.fallbackColor)
          yield* writeFrame(solid)
          fallbackApplied = true
        }
      }catch(e){
        released = false
        error = e.message
      }finally{
        initialized = false
        const h = handle
        handle = null
        try{ yield h.close() }catch(e){ if(!error) error = e.message; released = false }
      }
      return {released, fallbackApplied, error}
    }
  })
}

export function scanIte8291(hid){
  const matches = hid.devices().filter(matchesIte8291)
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
      driver: 'ite8291-perkey',
      brand: 'TongFang / ITE',
      name: `ITE 8291r3 (0x${pidHex}) · Per-key`,
      path: d.path,
      native: true,
      layout: '0',
      zoneCount: 0,
      minInterval: 33,
      keepAlive: 2500,
      points: ite8291Points,
      handoff: ITE8291_HANDOFF,
      meta: {vendorId: d.vendorId, productId: d.productId}
    })
  }
  return out
}
