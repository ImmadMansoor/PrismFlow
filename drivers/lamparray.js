// Generic USB-IF HID LampArray (Usage Page 0x59, Usage 0x01) driver.
// Implements the open USB-IF HID Lighting & Illumination specification used by
// Windows 11 Dynamic Lighting keyboards across HP, ASUS, Razer, Logitech, MSI,
// Acer, SteelSeries, Corsair, and Microsoft Surface hardware.

import {randomUUID} from 'node:crypto'
import {reportDriver} from './reports.js'
import {matches as matchesHpOmen} from '../omen.js'

export const LAMPARRAY_USAGE_PAGE = 0x59
export const LAMPARRAY_USAGE = 0x01
export const LAMPARRAY_KIND_KEYBOARD = 1
export const LAMPARRAY_MAX_LAMPS = 256

export const LAMPARRAY_HANDOFF =
  'Autonomous HID LampArray control was restored. Open Windows Settings → Personalization → Dynamic Lighting (or your laptop vendor app) to resume system effects.'

export function matchesGenericLampArray(d){
  if(!d || d.usagePage !== LAMPARRAY_USAGE_PAGE || d.usage !== LAMPARRAY_USAGE) return false
  // HP OMEN 0461:0003 uses our verified OMEN inset driver instead of the generic fallback.
  if(matchesHpOmen(d)) return false
  return true
}

export function buildLampMultiUpdateReports(colors, {maxChannel = 255} = {}){
  if(!Array.isArray(colors) || !colors.length || colors.length > LAMPARRAY_MAX_LAMPS){
    throw Error('Invalid LampArray frame length')
  }
  const packets = []
  for(let start = 0; start < colors.length; start += 8){
    const count = Math.min(8, colors.length - start)
    const isLast = start + count >= colors.length
    const report = Buffer.alloc(51)
    report[0] = 0x04 // LampMultiUpdateReport
    report[1] = count
    report[2] = isLast ? 0x01 : 0x00 // LampUpdateFlags: UpdateComplete on final chunk
    for(let i = 0; i < count; i++){
      const rgb = colors[start + i]
      if(!Array.isArray(rgb) || rgb.length !== 3 || !rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
        throw Error('Invalid LampArray RGB entry')
      }
      report.writeUInt16LE(start + i, 3 + i * 2)
      report[19 + i * 4] = Math.min(rgb[0], maxChannel)
      report[20 + i * 4] = Math.min(rgb[1], maxChannel)
      report[21 + i * 4] = Math.min(rgb[2], maxChannel)
      report[22 + i * 4] = maxChannel // Intensity
    }
    packets.push(report)
  }
  return packets
}

export function buildLampControlReport(autonomous){
  const report = Buffer.alloc(2)
  report[0] = 0x06 // LampArrayControlReport
  report[1] = autonomous ? 0x01 : 0x00
  return report
}

export function parseLampArrayAttributes(buf){
  if(!buf || buf.length < 23 || buf[0] !== 0x01) return null
  const lampCount = buf.readUInt16LE(1)
  const width = buf.readUInt32LE(3)
  const height = buf.readUInt32LE(7)
  const depth = buf.readUInt32LE(11)
  const kind = buf.readUInt32LE(15)
  const minUpdateIntervalUs = buf.readUInt32LE(19)
  if(lampCount < 1 || lampCount > LAMPARRAY_MAX_LAMPS) return null
  return {lampCount, width, height, depth, kind, minUpdateIntervalUs}
}

function readLampPoints(handle, attrs){
  const fallback = Array.from({length: attrs.lampCount}, (_, i) => [(i + 0.5) / attrs.lampCount, 0.5])
  if(!attrs.width || attrs.lampCount > 160) return fallback
  const coords = []
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  try{
    for(let id = 0; id < attrs.lampCount; id++){
      const req = Buffer.alloc(3)
      req[0] = 0x02 // LampAttributesRequestReport
      req.writeUInt16LE(id, 1)
      handle.sendFeatureReport([...req])
      const res = Buffer.from(handle.getFeatureReport(0x03, 32))
      if(res.length < 15 || res[0] !== 0x03) return fallback
      const x = res.readUInt32LE(3)
      const y = res.readUInt32LE(7)
      coords.push([x, y])
      if(x < minX) minX = x
      if(x > maxX) maxX = x
      if(y < minY) minY = y
      if(y > maxY) maxY = y
    }
  }catch{
    return fallback
  }
  const spanX = maxX - minX
  const spanY = maxY - minY
  if(spanX <= 0) return fallback
  return coords.map(([x, y]) => [
    Math.max(0.02, Math.min(0.98, (x - minX) / spanX)),
    spanY > 0 ? Math.max(0.05, Math.min(0.95, (y - minY) / spanY)) : 0.5
  ])
}

export function openGenericLampArray(path, hid, meta = {}){
  let handle = new hid.HID(path)
  let active = false
  const lampCount = meta.lampCount || 4
  const maxChannel = meta.maxChannel || 255

  function* setAutonomous(auto){
    const ctrl = buildLampControlReport(auto)
    try{
      yield handle.sendFeatureReport([...ctrl])
    }catch{
      // Some LampArray descriptors pad report 6 to 51 bytes.
      const padded = Buffer.alloc(51)
      ctrl.copy(padded)
      yield handle.sendFeatureReport(padded)
    }
  }

  return reportDriver({
    *send(colors){
      if(colors.length !== lampCount) throw Error('Invalid LampArray frame size')
      if(!active){
        yield* setAutonomous(false)
        active = true
      }
      for(const pkt of buildLampMultiUpdateReports(colors, {maxChannel})){
        yield handle.sendFeatureReport(pkt)
      }
    },
    *close(options = {}){
      if(!handle) return {released: true, fallbackApplied: false}
      let released = !active, fallbackApplied = false, error = null
      try{
        if(active){
          if(Array.isArray(options.fallbackColor) && options.fallbackColor.length === 3 &&
            options.fallbackColor.every(v => Number.isInteger(v) && v >= 0 && v <= 255)){
            const solid = Array.from({length: lampCount}, () => options.fallbackColor)
            try{
              for(const pkt of buildLampMultiUpdateReports(solid, {maxChannel})){
                yield handle.sendFeatureReport(pkt)
              }
              fallbackApplied = true
            }catch(e){ error = e.message }
          }
          yield* setAutonomous(true)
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

export function scanGenericLampArray(hid){
  const matches = hid.devices().filter(matchesGenericLampArray)
  const seen = new Set()
  const out = []
  for(const d of matches){
    if(!d.path || seen.has(d.path)) continue
    seen.add(d.path)
    let handle
    try{
      handle = new hid.HID(d.path)
      const attrBuf = Buffer.from(handle.getFeatureReport(0x01, 51))
      const attrs = parseLampArrayAttributes(attrBuf)
      if(!attrs || attrs.kind !== LAMPARRAY_KIND_KEYBOARD) continue
      const points = readLampPoints(handle, attrs)
      const label = [d.manufacturer, d.product].filter(Boolean).join(' ').trim() ||
        `HID LampArray (${d.vendorId.toString(16).toUpperCase().padStart(4, '0')}:${d.productId.toString(16).toUpperCase().padStart(4, '0')})`
      const layout = attrs.lampCount <= 8 ? String(attrs.lampCount) : '0'
      out.push({
        id: randomUUID(),
        driver: 'hid-lamparray',
        brand: d.manufacturer || 'Dynamic Lighting',
        name: `${label} · ${attrs.lampCount} ${attrs.lampCount === 1 ? 'zone' : attrs.lampCount <= 8 ? 'zones' : 'LEDs'}`,
        path: d.path,
        native: true,
        layout,
        zoneCount: attrs.lampCount <= 8 ? attrs.lampCount : 0,
        minInterval: Math.max(25, Math.min(120, Math.round((attrs.minUpdateIntervalUs || 33000) / 1000))),
        keepAlive: 1500,
        points,
        handoff: LAMPARRAY_HANDOFF,
        meta: {
          vendorId: d.vendorId,
          productId: d.productId,
          lampCount: attrs.lampCount,
          maxChannel: 255
        }
      })
    }catch{
      continue
    }finally{
      try{ handle?.close() }catch{}
    }
  }
  return out
}
