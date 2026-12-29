// Unified Native HID Keyboard Driver Registry.
// Combines verified and upstream-adapted open-source HID protocols across brands:
//   - HP OMEN 16 (native VHF LampArray 0461:0003)
//   - Lenovo Legion / LOQ / IdeaPad 4-Zone & Spectrum Per-Key (L5P-Keyboard-RGB & LenovoLegionToolkit, GPL-3.0)
//   - ASUS ROG / Strix / Zephyrus / Flow / TUF 1-Zone, 4-Zone & 178-LED Per-Key (seerge/g-helper, GPL-3.0)
//   - MSI Mystic Light 4-Zone, SteelSeries 3-Zone & SteelSeries Per-Key (mystickeys & msi-perkeyrgb, MIT)
//   - Acer Predator / Nitro ENE 4-Zone & Helios Per-Key (aaronparayil/RaptorSense, GPL-3.0)
//   - Dell Alienware / G-Series AlienFX v4 & Darfon v5 (T-Troll/alienfx-tools, MIT)
//   - TongFang / XMG / Eluktronics / Gigabyte / Tuxedo ITE 8291r3 Per-Key (v4n6/itectl, MIT)
//   - Razer Blade Laptop USB HID (AmirMDEV/razer-lighting-switch, MIT)
//   - Generic USB-IF HID LampArray / Windows 11 Dynamic Lighting (Usage Page 0x59)

import {createRequire} from 'node:module'
import {makeOmen} from '../omen.js'
import {omenPoints} from '../public/engine.js'
import {scanLenovo, openLenovo4Zone, openLenovoSpectrum} from './lenovo.js'
import {scanAsusAura, openAsusAura} from './asus.js'
import {scanMsi, openMsiMysticLight, openMsiSteelSeries3Zone, openMsiPerKey} from './msi.js'
import {scanAcer, openAcerEne, openAcerPh16} from './acer.js'
import {scanAlienware, openAlienwareV4, openAlienwareV5} from './alienware.js'
import {scanIte8291, openIte8291} from './ite8291.js'
import {scanRazerBlade, openRazerBlade} from './razer.js'
import {scanGenericLampArray, openGenericLampArray} from './lamparray.js'

const require = createRequire(import.meta.url)

export const OMEN_HANDOFF =
  'To return to HP OMEN Light Studio animations, open OMEN Gaming Hub → Lighting → Configure with OMEN Light Studio.'

export function openNativeDriver(descriptor, provider){
  const hid = provider || require('node-hid')
  switch(descriptor.driver){
    case 'hp-omen':{
      const omen = makeOmen(provider)
      const dev = omen.scan()
      if(!dev) throw Error('HP OMEN disconnected')
      return {
        send: colors => omen.send({id: dev.id, colors}),
        close: options => omen.close(options)
      }
    }
    case 'lenovo-4zone':
      return openLenovo4Zone(descriptor.path, hid)
    case 'lenovo-spectrum':
      return openLenovoSpectrum(descriptor.path, hid, descriptor.meta)
    case 'asus-aura':
      return openAsusAura(descriptor.path, hid, descriptor.meta)
    case 'msi-mystic':
      return openMsiMysticLight(descriptor.path, hid)
    case 'msi-steelseries-3zone':
      return openMsiSteelSeries3Zone(descriptor.path, hid)
    case 'msi-steelseries-perkey':
      return openMsiPerKey(descriptor.path, hid)
    case 'acer-ene-4zone':
      return openAcerEne(descriptor.path, hid)
    case 'acer-ph16-perkey':
      return openAcerPh16(descriptor.path, hid)
    case 'alienware-v5':
      return openAlienwareV5(descriptor.path, hid)
    case 'alienware-v4':
      return openAlienwareV4(descriptor.path, hid)
    case 'ite8291-perkey':
      return openIte8291(descriptor.path, hid)
    case 'razer-blade':
      return openRazerBlade(descriptor.path, hid)
    case 'hid-lamparray':
      return openGenericLampArray(descriptor.path, hid, descriptor.meta)
    default:
      throw Error('Unknown native driver: ' + descriptor.driver)
  }
}

export function makeNativeRegistry(provider){
  let devices = []
  let activeHandle = null
  let activeId = null

  function close(options = {}){
    const h = activeHandle
    activeHandle = null
    activeId = null
    if(!h) return {released: true, fallbackApplied: false}
    return h.close(options)
  }

  function scan(){
    close()
    devices = []
    if(!provider && process.platform !== 'win32') return []
    const hid = provider || require('node-hid')
    const found = []
    const seenPaths = new Set()

    // 1. Verified HP OMEN 4-zone fast-path (preserves exact QWER/ASDF inset map).
    try{
      const omen = makeOmen(provider)
      const o = omen.scan()
      omen.close()
      if(o){
        found.push({
          id: o.id,
          driver: 'hp-omen',
          brand: 'HP',
          name: o.name,
          path: 'hp-omen-vhf',
          native: true,
          layout: 'omen',
          zoneCount: 4,
          canCalibrate: true,
          canCheckZones: true,
          minInterval: 33,
          keepAlive: 900,
          points: omenPoints,
          handoff: OMEN_HANDOFF,
          meta: {}
        })
      }
    }catch{}

    // 2. Brand-specific HID drivers + Generic USB-IF HID LampArray (Windows Dynamic Lighting).
    const scanners = [
      scanLenovo,
      scanAsusAura,
      scanMsi,
      scanAcer,
      scanAlienware,
      scanIte8291,
      scanRazerBlade,
      scanGenericLampArray
    ]
    for(const fn of scanners){
      try{
        for(const dev of fn(hid)){
          if(dev.path && seenPaths.has(dev.path)) continue
          if(dev.path) seenPaths.add(dev.path)
          found.push(dev)
        }
      }catch{}
    }

    devices = found
    return devices.map(publicDescriptor)
  }

  function publicDescriptor(d){
    return {
      id: d.id,
      driver: d.driver,
      brand: d.brand,
      name: d.name,
      native: true,
      live: true,
      layout: d.layout,
      zoneCount: d.zoneCount,
      canCalibrate: Boolean(d.canCalibrate),
      canCheckZones: Boolean(d.canCheckZones),
      points: d.points,
      handoff: d.handoff
    }
  }

  function get(id){
    return devices.find(d => d.id === id) || null
  }

  function owns(id){
    return Boolean(get(id))
  }

  function send({id, colors}){
    const desc = get(id)
    if(!desc) throw Error('Keyboard disconnected. Scan again.')
    if(!activeHandle || activeId !== id){
      close()
      activeHandle = openNativeDriver(desc, provider)
      activeId = id
    }
    activeHandle.send(colors)
  }

  return {scan, get, owns, send, close, publicDescriptor}
}
