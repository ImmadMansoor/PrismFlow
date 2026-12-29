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
  function setPlaying(playing,now){
    if(!cfg||cfg.playing===playing)return false
    cfg={...cfg,time:clock(now),playing}
    origin=now
    return true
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
  function snapshot(now){
    if(!cfg)return null
    return {effect:cfg.effect,speed:cfg.speed,time:clock(now),playing:cfg.playing}
  }
  return {update,hit,setPlaying,colors,snapshot,setManual(data){frame(data);manual=data;hits=[]}}
}

function validRgb(c){
  return Array.isArray(c)&&c.length===3&&c.every(v=>Number.isInteger(v)&&v>=0&&v<=255)
}

export function createSessionManager({
  omen,
  spawnWorker=()=>new Worker(new URL('./output-worker.js',import.meta.url)),
  startActivity=activity,
  releaseTimeoutMs=2500
}){
  let state='idle'
  let session=null
  let lastRelease=null
  const clients=new Set()

  function sendJson(ws,obj){
    if(ws.readyState===1)ws.send(JSON.stringify(obj))
  }
  function broadcast(obj){
    const text=JSON.stringify(obj)
    for(const ws of clients)if(ws.readyState===1)ws.send(text)
  }
  function broadcastRaw(text){
    for(const ws of clients)if(ws.readyState===1)ws.send(text)
  }

  function status(){
    const now=performance.now()
    return {
      state,
      device:session?{id:session.id,name:session.name,native:session.native,live:true}:null,
      playing:session?session.player.snapshot(now)?.playing??true:false,
      persistInTray:session?session.persistInTray:false,
      activity:session?session.activityState:'off',
      frames:session?session.frames:0,
      effect:session?session.player.snapshot(now):null,
      lastRelease
    }
  }

  function emitStatus(extra={}){
    broadcast({type:'status',...status(),...extra})
  }

  function stopInput(s){
    if(!s)return
    if(s.stopInput){
      try{s.stopInput()}catch{}
      s.stopInput=null
    }
    s.activityState='off'
  }

  function setActivity(s,enabled){
    if(!s||state!=='streaming')return
    if(!enabled){
      stopInput(s)
      emitStatus()
      return
    }
    if(s.stopInput)return
    s.activityState='starting'
    emitStatus()
    s.stopInput=startActivity(()=>{
      if(session!==s||state!=='streaming')return
      if(!s.focused){
        s.player.hit(2,performance.now())
        draw(s)
      }
    },()=>{
      if(session!==s||state!=='streaming')return
      s.activityState='on'
      broadcastRaw('activity-ready')
      emitStatus()
    },()=>{
      if(session!==s)return
      s.stopInput=null
      s.activityState='error'
      broadcastRaw('activity-error')
      emitStatus()
    })
  }

  function draw(s){
    if(!s||session!==s||state!=='streaming'||!s.ready)return
    clearTimeout(s.timer)
    const now=performance.now()
    const colors=s.player.colors(now)
    if(!colors)return
    const signature=JSON.stringify(colors)
    const elapsed=now-s.sent
    if(elapsed>=33&&(signature!==s.previous||elapsed>=900)){
      s.previous=signature
      s.sent=now
      s.ready=false
      s.worker.postMessage({type:'frame',colors})
    }else{
      s.timer=setTimeout(()=>draw(s),signature===s.previous?30:Math.max(2,33-elapsed))
    }
  }

  function start(id,meta={}){
    if(session)throw Error('Session already active')
    if(!omen.owns(id))throw Error('Scan again to connect OMEN')
    omen.close()
    const worker=spawnWorker()
    const s={
      id,
      name:meta.name||'HP OMEN · 4 zones',
      native:true,
      worker,
      player:renderer(),
      ready:false,
      previous:'',
      sent:-Infinity,
      timer:null,
      frames:0,
      focused:true,
      persistInTray:false,
      stopInput:null,
      activityState:'off',
      stopping:null
    }
    session=s
    state='streaming'
    lastRelease=null

    worker.on('message',msg=>{
      if(session!==s)return
      if(msg==='ready'||msg?.type==='ready'){
        if(!s.ready&&s.previous)s.frames++
        if(s.frames===1||s.frames%8===0)broadcastRaw('frames:'+s.frames)
        s.ready=true
        draw(s)
        return
      }
      if(msg?.type==='released'&&s.resolveRelease){
        s.resolveRelease({
          ok:Boolean(msg.ok),
          fallbackApplied:Boolean(msg.fallbackApplied),
          error:msg.error||null
        })
      }
    })
    worker.on('error',err=>{
      if(session!==s)return
      if(s.resolveRelease){
        s.resolveRelease({ok:false,fallbackApplied:false,error:err.message})
        return
      }
      clearTimeout(s.timer)
      stopInput(s)
      session=null
      state='release_unconfirmed'
      lastRelease={ok:false,fallbackApplied:false,error:err.message,at:Date.now(),reason:'worker_error'}
      emitStatus({message:'OMEN connection dropped. Release unconfirmed.'})
    })
    worker.on('exit',()=>{
      if(session!==s)return
      if(s.resolveRelease){
        s.resolveRelease({ok:false,fallbackApplied:false,error:'Worker exited before confirming release'})
        return
      }
      clearTimeout(s.timer)
      stopInput(s)
      session=null
      if(state==='streaming'){
        state='release_unconfirmed'
        lastRelease={ok:false,fallbackApplied:false,error:'Worker exited unexpectedly',at:Date.now(),reason:'worker_exit'}
        emitStatus({message:'OMEN worker stopped unexpectedly. Release unconfirmed.'})
      }
    })
    emitStatus()
    return s
  }

  function stop(options={}){
    const s=session
    if(!s){
      if(state!=='idle'&&state!=='released'&&state!=='release_unconfirmed')state='idle'
      return Promise.resolve({state,ok:true,fallbackApplied:false,error:null})
    }
    if(s.stopping)return s.stopping
    clearTimeout(s.timer)
    stopInput(s)
    state='releasing'
    emitStatus({message:'Releasing HP OMEN…'})
    const fallbackColor=validRgb(options.fallbackColor)?options.fallbackColor:undefined

    s.stopping=new Promise(resolve=>{
      let settled=false
      const finishRelease=result=>{
        if(settled)return
        settled=true
        clearTimeout(guard)
        s.resolveRelease=null
        if(session===s)session=null
        state=result.ok?'released':'release_unconfirmed'
        lastRelease={
          ok:result.ok,
          fallbackApplied:Boolean(result.fallbackApplied),
          error:result.error||null,
          at:Date.now(),
          reason:options.reason||'stop'
        }
        emitStatus({
          message:result.ok
            ?(result.fallbackApplied
              ?'Released · Fallback static color sent and autonomous mode requested.'
              :'Released · OMEN Lighting returned to autonomous mode.')
            :'Release unconfirmed · '+(result.error||'No confirmation from HID driver.')
        })
        if(!result.ok){
          try{s.worker.terminate?.()}catch{}
        }
        resolve({state,...result})
      }
      s.resolveRelease=finishRelease
      const guard=setTimeout(()=>{
        finishRelease({ok:false,fallbackApplied:false,error:'Timed out waiting for HID release confirmation'})
      },releaseTimeoutMs)
      try{
        s.worker.postMessage({type:'stop',fallbackColor})
      }catch(e){
        finishRelease({ok:false,fallbackApplied:false,error:e.message})
      }
    })
    return s.stopping
  }

  function setPlaying(playing){
    if(!session||state!=='streaming')return false
    const changed=session.player.setPlaying(Boolean(playing),performance.now())
    if(changed){
      draw(session)
      emitStatus()
    }
    return true
  }

  function setPersistInTray(enabled){
    if(!session)return false
    session.persistInTray=Boolean(enabled)
    emitStatus()
    return true
  }

  function attachClient(client){
    clients.add(client)
    let alive=true
    let ownsPendingAuth=!session
    const auth=ownsPendingAuth?setTimeout(()=>{if(!session)client.terminate()},4000):null
    const ping=setInterval(()=>{
      if(!alive)return client.terminate()
      alive=false
      client.ping()
    },5000)
    ping.unref?.()
    client.on('pong',()=>{alive=true})

    if(session){
      sendJson(client,{type:'status',...status()})
    }

    client.on('message',raw=>{
      try{
        const msg=JSON.parse(raw)
        if(msg.type==='attach'){
          clearTimeout(auth)
          sendJson(client,{type:'status',...status()})
          return
        }
        if(msg.type==='stop'){
          clearTimeout(auth)
          stop({fallbackColor:msg.fallbackColor,reason:'user_stop'})
          return
        }
        if(!session){
          if(!msg.id||!omen.owns(msg.id))return client.close()
          clearTimeout(auth)
          start(msg.id,{name:msg.name})
          return
        }
        clearTimeout(auth)
        if(msg.id&&session.id===msg.id){
          sendJson(client,{type:'status',...status()})
          return
        }
        if(state!=='streaming')return
        const now=performance.now()
        switch(msg.type){
          case 'effect': session.player.update(msg,now);break
          case 'manual': session.player.setManual(msg.colors);break
          case 'hit': session.player.hit(msg.slot,now);break
          case 'focus': session.focused=msg.focused!==false;break
          case 'activity': setActivity(session,msg.enabled===true);break
          case 'persist': setPersistInTray(msg.enabled===true);break
          default: return client.close()
        }
        draw(session)
      }catch{
        client.close()
      }
    })

    function onDisconnect(){
      clearTimeout(auth)
      clearInterval(ping)
      clients.delete(client)
      if(clients.size===0&&session&&!session.persistInTray&&state==='streaming'){
        stop({reason:'ui_disconnect'})
      }
    }
    client.on('close',onDisconnect)
    client.on('error',onDisconnect)
  }

  return {
    busy:()=>state==='streaming'||state==='releasing',
    status,
    start,
    stop,
    setPlaying,
    setPersistInTray,
    attachClient
  }
}

export function attachPlayback(server,host,omen){
  const ws=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false})
  const manager=createSessionManager({omen})
  server.on('upgrade',(req,socket,head)=>{
    if(req.headers.host!==host||req.headers.origin!=='http://'+host||req.url!=='/live')
      return socket.destroy()
    ws.handleUpgrade(req,socket,head,client=>manager.attachClient(client))
  })
  return manager
}
