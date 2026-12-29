import {Worker} from 'node:worker_threads'
import {WebSocketServer} from 'ws'
import {activity} from './activity.js'
import {frame} from './omen.js'
import {effects,omenSampler} from './public/engine.js'

export function renderer(){
  let cfg,origin,manual,hits=[]
  const clock=now=>cfg.time+(cfg.playing?(now-origin)*cfg.speed/1000:0)
  function update(c,now){
    if(!Number.isInteger(c.effect)||!effects[c.effect]||
       !Number.isFinite(c.speed)||c.speed<.25||c.speed>2||
       !Number.isFinite(c.time)||c.time<0||typeof c.playing!=='boolean'||
       !Array.isArray(c.palette)||c.palette.length!==256||
       !c.palette.every(rgb=>Array.isArray(rgb)&&rgb.length===3&&rgb.every(v=>Number.isInteger(v)&&v>=0&&v<=255)))
      throw Error('Invalid effect')
    if(!cfg||cfg.effect!==c.effect||c.reset)hits=[]
    cfg=c;origin=now;manual=null
  }
  function hit(slot,now){
    if(!cfg||manual||!cfg.playing||!Number.isInteger(slot)||slot<0||slot>3)return
    hits.push({slot,t:clock(now),fresh:true})
    if(hits.length>24)hits.shift()
  }
  function colors(now){
    if(manual)return manual
    if(!cfg)return null
    const t=clock(now)
    // Start at the first available hardware frame, even during a slow write.
    for(const h of hits)if(h.fresh){h.t=t;h.fresh=false}
    hits=hits.filter(h=>t-h.t<2)
    return omenSampler(cfg.effect,t,hits).map(v=>cfg.palette[Math.round(v*255)])
  }
  return {update,hit,colors,setManual(data){frame(data);manual=data;hits=[]}}
}

export function attachPlayback(server,host,omen){
  const ws=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false})
  let session=null
  server.on('upgrade',(req,socket,head)=>{
    if(req.headers.host!==host||req.headers.origin!=='http://'+host||req.url!=='/live'||session)
      return socket.destroy()
    ws.handleUpgrade(req,socket,head,client=>{
      let worker,ready=false,closed=false,alive=true,focused=true,stopInput
      let previous='',sent=-Infinity,timer,frames=0
      const player=renderer()
      const auth=setTimeout(()=>client.terminate(),3000)
      const ping=setInterval(()=>{
        if(!alive)return client.terminate()
        alive=false;client.ping()
      },5000)
      client.on('pong',()=>{alive=true})
      function finish(){
        if(closed)return
        closed=true
        clearTimeout(timer);clearTimeout(auth);clearInterval(ping)
        stopInput?.()
        worker?.postMessage(null)
        client.close()
      }
      function draw(){
        if(!ready||closed)return
        clearTimeout(timer)
        const now=performance.now()
        const colors=player.colors(now)
        if(!colors)return
        const signature=JSON.stringify(colors)
        const elapsed=now-sent
        if(elapsed>=33&&(signature!==previous||elapsed>=900)){
          previous=signature;sent=now;ready=false
          worker.postMessage(colors)
        }else timer=setTimeout(draw,signature===previous?30:Math.max(2,33-elapsed))
      }
      function input(enabled){
        if(!enabled){
          stopInput?.();stopInput=null
        }else if(!stopInput){
          stopInput=activity(()=>{
            if(!focused){player.hit(2,performance.now());draw()}
          },()=>client.send('activity-ready'),()=>{
            stopInput=null;client.send('activity-error')
          })
        }
      }
      client.on('message',raw=>{
        try{
          const msg=JSON.parse(raw)
          if(!worker){
            if(session||!omen.owns(msg.id))return finish()
            clearTimeout(auth)
            omen.close()
            worker=new Worker(new URL('./output-worker.js',import.meta.url))
            session={finish}
            worker.on('error',finish)
            worker.on('exit',()=>{session=null;finish()})
            worker.on('message',()=>{
              if(closed)return
              if(!ready&&previous)frames++
              if(frames===1||frames%8===0)client.send('frames:'+frames)
              ready=true;draw()
            })
            return
          }
          if(closed)return
          const now=performance.now()
          switch(msg.type){
            case 'effect': player.update(msg,now);break
            case 'manual': player.setManual(msg.colors);break
            case 'hit': player.hit(msg.slot,now);break
            case 'focus': focused=msg.focused!==false;break
            case 'activity': input(msg.enabled===true);break
            default:return finish()
          }
          draw()
        }catch{finish()}
      })
      client.on('close',finish)
      client.on('error',finish)
    })
  })
  return {busy:()=>!!session,stop:()=>session?.finish()}
}
