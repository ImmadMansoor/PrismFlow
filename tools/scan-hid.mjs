// Read-only HID lighting diagnostic tool for PrismFlow.
// Run on any Windows laptop (`node tools/scan-hid.mjs`) to see detected PrismFlow
// drivers and any candidate vendor-defined / LampArray HID lighting endpoints.

import {createRequire} from 'node:module'
import {makeNativeRegistry} from '../drivers/registry.js'

const require = createRequire(import.meta.url)
const hid = require('node-hid')

const hex = (n, w = 4) => '0x' + (n ?? 0).toString(16).toUpperCase().padStart(w, '0')

console.log('=== PrismFlow Native Scan ===')
const reg = makeNativeRegistry()
const found = reg.scan()
if(found.length){
  for(const d of found){
    console.log(`  [MATCH] ${d.brand} | driver=${d.driver} | ${d.name} | points=${d.points.length}`)
  }
}else{
  console.log('  (No native driver matched)')
}

console.log('\n=== Candidate Lighting / Vendor HID Interfaces (read-only) ===')
const all = hid.devices().filter(d => d.usagePage === 0x59 || d.usagePage >= 0xff00)
const seen = new Set()
for(const d of all){
  const key = `${d.vendorId}:${d.productId}:${d.usagePage}:${d.usage}:${d.interface}`
  if(seen.has(key)) continue
  seen.add(key)
  console.log(
    `  VID=${hex(d.vendorId)} PID=${hex(d.productId)} page=${hex(d.usagePage)} usage=${hex(d.usage)} ` +
    `iface=${d.interface} | ${d.manufacturer || '?'} / ${d.product || '?'}`
  )
}
