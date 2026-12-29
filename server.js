import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {makeBridge} from './hardware.js'

const bridge=makeBridge()
const host='127.0.0.1:5173'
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
createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; media-src blob:; frame-ancestors 'none'; object-src 'none'")
  res.setHeader('Cache-Control','no-store')
  if(req.headers.host!==host){res.writeHead(403).end();return}
  const path=req.url
  if(path==='/favicon.ico'){res.writeHead(204).end();return}
  if(req.method==='GET' && Object.hasOwn(assets,path)){
    try{
      const data=await readFile(new URL(assets[path],import.meta.url))
      res.writeHead(200,{'Content-Type':types[path==='/'?'html':path.split('.').pop()]||'text/plain; charset=utf-8'}).end(data)
    }catch{res.writeHead(404).end()}
    return
  }
  if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json'){
    res.writeHead(403).end();return
  }
  res.setHeader('Content-Type','application/json')
  try{
    let body=''
    for await(const chunk of req){
      body+=chunk
      if(body.length>50000)throw Error('Frame too large')
    }
    if(path==='/scan') res.end(JSON.stringify(await bridge.scan()))
    else if(path==='/frame'){bridge.send(JSON.parse(body));res.end('{}')}
    else res.writeHead(404).end()
  }catch(err){res.writeHead(400).end(JSON.stringify({error:err.message}))}
}).listen(5173,'127.0.0.1',()=>console.log('PrismFlow  http://'+host))

