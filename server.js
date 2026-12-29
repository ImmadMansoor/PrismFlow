import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {makeBridge} from './hardware.js'
import {makeNativeRegistry} from './drivers/registry.js'
import {attachPlayback} from './playback.js'

const bridge=makeBridge()
const native=makeNativeRegistry()
const appMode=process.env.PRISMFLOW_APP==='1'
let shuttingDown=false

async function shutdown(code=0){
  if(shuttingDown)return
  shuttingDown=true
  try{
    await Promise.race([
      playback.stop({reason:'shutdown'}),
      new Promise(resolve=>setTimeout(resolve,2800))
    ])
  }finally{
    server.close()
    bridge.close()
    native.close()
    process.exit(code)
  }
}
process.on('exit',()=>native.close())
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{shutdown(0)})

async function scan(){
  if(playback.busy())throw Error('A lighting stream is active. Stop the current stream or wait a moment and scan again.')
  let nativeDevices=[],reason
  try{nativeDevices=native.scan()}catch(e){reason=e.message}
  try{
    const openrgb=(await bridge.scan()).map(d=>({
      ...d,
      driver:'openrgb',
      brand:'OpenRGB',
      native:false,
      live:true,
      layout:d.points.length<=4?String(d.points.length):'0',
      handoff:'Reapply your previous lighting profile in OpenRGB if desired.'
    }))
    const devices=[...nativeDevices,...openrgb]
    if(!devices.length&&reason)throw Error(reason)
    return devices
  }catch(e){
    if(nativeDevices.length)return nativeDevices
    throw Error(reason||e.message)
  }
}

const host='127.0.0.1:5174'
const assets={
  '/fizz.js':'public/fizz.js',
  '/perspective.js':'node_modules/perspective-transform/dist/perspective-transform.js',
  '/':'public/index.html','/app.js':'public/app.js','/style.css':'public/style.css',
  '/engine.js':'public/engine.js','/video.js':'public/video.js',
  '/inter.woff2':'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  '/icons.js':'node_modules/lucide/dist/umd/lucide.min.js',
  '/color.js':'node_modules/chroma-js/dist/chroma.min.cjs',
  '/license':'LICENSE','/notices':'NOTICES.md'
}
const types={html:'text/html',css:'text/css',js:'text/javascript',woff2:'font/woff2'}

function authorizedPost(req){
  if(req.method!=='POST'||req.headers['content-type']!=='application/json')return false
  if(req.headers.origin==='http://'+host)return true
  return !req.headers.origin&&req.headers['x-prismflow-client']==='native-tray'
}

const server=createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self' ws://127.0.0.1:5174; style-src 'self' 'unsafe-inline'; media-src blob:; frame-ancestors 'none'; object-src 'none'")
  res.setHeader('Cache-Control','no-store')
  if(req.headers.host!==host){res.writeHead(403).end();return}
  const path=new URL(req.url,'http://'+host).pathname
  if(path==='/favicon.ico'){res.writeHead(204).end();return}
  if(req.method==='GET'&&path==='/health'){
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
      ok:true,
      version:'0.12.0',
      pid:process.pid,
      appMode,
      drivers:[
        'hp-omen','lenovo-spectrum','lenovo-4zone','asus-aura',
        'msi-steelseries-perkey','msi-mystic','msi-steelseries-3zone',
        'acer-ene-4zone','acer-ph16-perkey',
        'alienware-v5','alienware-v4',
        'ite8291-perkey','razer-blade','hid-lamparray','openrgb'
      ],
      session:playback.status()
    }))
    return
  }
  if(req.method==='GET'&&path==='/session'){
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(playback.status()))
    return
  }
  if(req.method==='GET' && Object.hasOwn(assets,path)){
    try{
      const data=await readFile(new URL(assets[path],import.meta.url))
      res.writeHead(200,{'Content-Type':types[path==='/'?'html':path.split('.').pop()]||'text/plain; charset=utf-8'}).end(data)
    }catch{res.writeHead(404).end()}
    return
  }
  if(!authorizedPost(req)){
    res.writeHead(403).end();return
  }
  res.setHeader('Content-Type','application/json')
  try{
    let body=''
    for await(const chunk of req){
      body+=chunk
      if(body.length>50000)throw Error('Frame too large')
    }
    const packet=body?JSON.parse(body):{}
    if(path==='/scan') res.end(JSON.stringify(await scan()))
    else if(path==='/frame'){
      if(native.owns(packet.id))native.send(packet)
      else bridge.send(packet)
      res.end('{}')
    }
    else if(path==='/stop'){
      if(native.owns(packet.id))res.end(JSON.stringify(native.close({fallbackColor:packet.fallbackColor})))
      else res.end(JSON.stringify({released:true,fallbackApplied:false}))
    }
    else if(path==='/session/stop'){
      const result=await playback.stop({fallbackColor:packet.fallbackColor,reason:packet.reason||'api_stop'})
      res.end(JSON.stringify(result))
    }
    else if(path==='/session/pause'){
      playback.setPlaying(packet.playing!==false)
      res.end(JSON.stringify(playback.status()))
    }
    else if(path==='/session/tray'){
      playback.setPersistInTray(packet.enabled===true)
      res.end(JSON.stringify(playback.status()))
    }
    else if(path==='/shutdown'){
      const result=await playback.stop({fallbackColor:packet.fallbackColor,reason:'tray_quit'})
      res.end(JSON.stringify({ok:true,...result}))
      setTimeout(()=>shutdown(0),30)
    }
    else res.writeHead(404).end()
  }catch(err){res.writeHead(400).end(JSON.stringify({error:err.message}))}
})
const playback=attachPlayback(server,host,native,bridge)
server.listen(5174,'127.0.0.1',()=>console.log('PrismFlow  http://'+host))
