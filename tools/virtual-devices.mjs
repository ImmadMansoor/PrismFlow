// Test-only service. No real device enumeration or hardware writes.
import {createServer,get} from 'node:http'
import {EventEmitter} from 'node:events'
import {models} from './driver-fixtures.mjs'
import {attachPlayback} from '../playback.js'
import {nativeStream} from '../drivers/registry.js'
import {deviceKeys} from '../public/board.js'
import {makeBridge} from '../hardware.js'

const host='127.0.0.1:5175'
const devices=models.map(d=>d.zoneCount?d:{...d,...deviceKeys(d.points,d)})
const native={owns:id=>devices.some(d=>d.id===id),get:id=>devices.find(d=>d.id===id),close(){}}
const mockHid={HIDAsync:{open:async()=>({
  async sendFeatureReport(packet){return packet.length},
  async write(packet){return packet.length},
  async getFeatureReport(id,n){const b=Buffer.alloc(n);b[0]=id;b[1]=0xca;b[4]=4;return b},
  async close(){}
})}}
const bridge=makeBridge(()=>Object.assign(new EventEmitter(),{
  connect:async()=>{},isConnected:true,setCustomMode(){},disconnect(){},updateLeds(){},
  getAllControllerData:async()=>[{type:5,deviceId:0,name:'openrgb-120',leds:Array(120).fill({}),zones:[]}]
}))
const [keyboard]=await bridge.scan()
const list=[...devices,{...keyboard,driver:'openrgb',native:false,live:true,layout:'0'}]
const server=createServer((req,res)=>{
  if(req.headers.host!==host)return res.writeHead(403).end()
  const json=obj=>res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(obj))
  if(req.url==='/health')return json({virtual:true,pid:process.pid,session:manager.status()})
  if(req.url==='/session')return json(manager.status())
  if(req.url==='/scan')return json(list)
  if(req.method!=='GET'||!/^\/[a-zA-Z0-9.-]*$/.test(req.url))return res.writeHead(404).end()
  // Serve only the Studio's static files from the running app.
  get('http://127.0.0.1:5174'+req.url,response=>{
    res.writeHead(response.statusCode,{'Content-Type':response.headers['content-type'],'Cache-Control':'no-store'})
    response.pipe(res)
  }).on('error',()=>res.writeHead(502).end())
})
const manager=attachPlayback(server,host,native,bridge,d=>nativeStream(d,mockHid))
server.listen(5175,'127.0.0.1',()=>process.send?.('ready'))
process.on('disconnect',()=>process.exit(0))
