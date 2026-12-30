import {Worker} from 'node:worker_threads'
import {WebSocketServer} from 'ws'
import {activity} from './activity.js'
import {startAudioCapture} from './audio.js'
import {frame} from './omen.js'
import {OMEN_HANDOFF} from './drivers/registry.js'
import {
  effects,
  omenPoints,
  normalizeOverlay,
  normalizeAudio,
  sampleCompositeOmen,
  sampleCompositePoints
} from './public/engine.js'

function validOrder(order){
  return Array.isArray(order)&&order.length===3&&order.slice().sort().join()==='0,1,2'
}

function validHex(value){
  return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)
}

export function renderer({native=true,layout,points=omenPoints,zoneCount}={}){
  const useOmenLayout=layout==='omen'||(layout===undefined&&native)
  const count=Number.isInteger(zoneCount)?zoneCount:(points.length<=8?points.length:0)
  let cfg,origin,manual,hits=[],hitSeq=0,audioState=null
  const clock=now=>cfg.time+(cfg.playing?(now-origin)*cfg.speed/1000:0)
  function update(c,now){
    if(!Number.isInteger(c.effect)||!effects[c.effect]||
       !Number.isFinite(c.speed)||c.speed<.25||c.speed>2||
       !Number.isFinite(c.time)||c.time<0||typeof c.playing!=='boolean'||
       !Array.isArray(c.palette)||c.palette.length!==256||
       !c.palette.every(rgb=>Array.isArray(rgb)&&rgb.length===3&&rgb.every(v=>Number.isInteger(v)&&v>=0&&v<=255)))
      throw Error('Invalid effect')
    const brightness=Number.isFinite(c.brightness)?Math.max(0,Math.min(1,c.brightness)):1
    const order=validOrder(c.order)?c.order:[0,1,2]
    const overlay=normalizeOverlay(c.overlay)
    const audio=normalizeAudio(c.audio)
    const colors=c.colors&&validHex(c.colors.a)&&validHex(c.colors.b)
      ?{a:c.colors.a.toLowerCase(),b:c.colors.b.toLowerCase()}
      :null
    if(!cfg||cfg.effect!==c.effect||c.reset){
      hits=[]
      hitSeq=Number.isInteger(c.hitCount)&&c.hitCount>=0?c.hitCount:0
    }
    cfg={...c,brightness,order,overlay,audio,colors}
    origin=now
    manual=null
  }
  function setAudioState(state){
    audioState=state
  }
  function hit(slotOrPoint,now,opts={}){
    if(!cfg||manual||!cfg.playing)return false
    let slot,x,y
    if(typeof slotOrPoint==='number'){
      if(!Number.isInteger(slotOrPoint)||slotOrPoint<0||slotOrPoint>3)return false
      slot=slotOrPoint
      ;[x,y]=omenPoints[slotOrPoint]
    }else if(slotOrPoint&&Number.isFinite(slotOrPoint.x)&&Number.isFinite(slotOrPoint.y)){
      slot=Number.isInteger(slotOrPoint.slot)&&slotOrPoint.slot>=0&&slotOrPoint.slot<=3
        ?slotOrPoint.slot:2
      x=slotOrPoint.x
      y=slotOrPoint.y
    }else return false
    const replaceMs=opts.replaceRecentHelperMs||0
    const prev=hits[hits.length-1]
    const upgrading=replaceMs>0&&prev?.source==='helper'&&now-prev.wallTime<=replaceMs
    const seq=upgrading?(prev.seq||hitSeq):(++hitSeq)
    const entry={slot,x,y,t:clock(now),fresh:true,source:opts.source||'ui',wallTime:now,seq}
    if(upgrading){
      hits[hits.length-1]=entry
      return true
    }
    hits.push(entry)
    if(hits.length>24)hits.shift()
    return true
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
    const maxAge=cfg.overlay?Math.max(2,2/cfg.overlay.decay):2
    hits=hits.filter(h=>t-h.t<maxAge)
    const liveAudio=cfg.audio&&audioState?{
      level:audioState.level,
      bass:audioState.bass,
      mid:audioState.mid,
      high:audioState.high,
      bands:audioState.bands,
      beatCount:audioState.beatCount,
      beatAge:audioState.beatAt>=0?(now-audioState.beatAt)/1000:99,
      beatPulse:audioState.beatAt>=0?Math.max(0,Math.exp(-(now-audioState.beatAt)/240)):0
    }:null
    const renderCfg={...cfg,hitCount:hitSeq}
    if(useOmenLayout){
      return sampleCompositeOmen(renderCfg,t,hits,liveAudio)
    }
    return sampleCompositePoints(renderCfg,points,count,t,hits,liveAudio)
  }
  function snapshot(now){
    if(!cfg)return null
    return {
      effect:cfg.effect,
      speed:cfg.speed,
      time:clock(now),
      playing:cfg.playing,
      brightness:cfg.brightness,
      colors:cfg.colors||null,
      hitCount:hitSeq,
      overlay:cfg.overlay,
      audio:cfg.audio
    }
  }
  function setManual(data){
    if(useOmenLayout)frame(data)
    else if(!Array.isArray(data)||data.length!==points.length)throw Error('Invalid LED frame')
    manual=data
    hits=[]
  }
  return {update,hit,setPlaying,setAudioState,colors,snapshot,setManual}
}

function validRgb(c){
  return Array.isArray(c)&&c.length===3&&c.every(v=>Number.isInteger(v)&&v>=0&&v<=255)
}

export function createSessionManager({
  omen=null,
  native=null,
  bridge=null,
  spawnWorker=descriptor=>new Worker(new URL('./output-worker.js',import.meta.url),{workerData:descriptor}),
  startActivity=activity,
  startAudio=startAudioCapture,
  releaseTimeoutMs=2500
}){
  let state='idle'
  let session=null
  let lastRelease=null
  const clients=new Set()
  const controllers=new Set()
  const audioSubs=new Set()
  let stopAudioHandle=null
  let audioStatus='off'
  const sharedAudio={
    level:0,
    bass:0,
    mid:0,
    high:0,
    bands:[0,0,0,0,0,0,0,0],
    beatCount:0,
    beatAt:-1
  }

  function audioNeeded(){
    return audioSubs.size>0||Boolean(session&&state==='streaming'&&session.audioEnabled)
  }

  function syncAudioCapture(){
    if(audioNeeded()){
      if(stopAudioHandle)return
      audioStatus='starting'
      emitAudioStatus()
      stopAudioHandle=startAudio(sample=>{
        const now=performance.now()
        sharedAudio.level=sample.level
        sharedAudio.bass=sample.bass
        sharedAudio.mid=sample.mid
        sharedAudio.high=sample.high
        sharedAudio.bands=sample.bands
        if(sample.beat){
          sharedAudio.beatCount++
          sharedAudio.beatAt=now
        }
        if(session&&state==='streaming'&&session.audioEnabled){
          session.player.setAudioState(sharedAudio)
          draw(session)
        }
        if(audioSubs.size>0){
          const packet=JSON.stringify({
            type:'audio',
            level:sample.level,
            bass:sample.bass,
            mid:sample.mid,
            high:sample.high,
            beat:sample.beat,
            beatCount:sharedAudio.beatCount,
            bands:sample.bands
          })
          for(const ws of audioSubs)if(ws.readyState===1)ws.send(packet)
        }
      },()=>{
        audioStatus='on'
        emitAudioStatus()
      },()=>{
        stopAudioHandle=null
        audioStatus='error'
        emitAudioStatus()
      })
    }else if(stopAudioHandle){
      const stopFn=stopAudioHandle
      stopAudioHandle=null
      audioStatus='off'
      try{stopFn()}catch{}
      emitAudioStatus()
    }
  }

  function emitAudioStatus(){
    const msg=JSON.stringify({type:'audio-status',status:audioStatus})
    const targets=new Set([...audioSubs,...controllers])
    for(const ws of targets)if(ws.readyState===1)ws.send(msg)
  }

  function resolveNative(id,meta={}){
    if(native?.owns?.(id)) return native.get(id)
    if(omen?.owns?.(id)){
      return {
        id,
        driver:'hp-omen',
        brand:'HP',
        name:meta.name||'HP OMEN · 4 zones',
        path:'hp-omen-vhf',
        native:true,
        layout:'omen',
        zoneCount:4,
        canCalibrate:true,
        canCheckZones:true,
        minInterval:33,
        keepAlive:900,
        points:omenPoints,
        handoff:OMEN_HANDOFF,
        meta:{}
      }
    }
    return null
  }

  function sendJson(ws,obj){
    if(ws.readyState===1)ws.send(JSON.stringify(obj))
  }
  function broadcastControllers(obj,exclude=null){
    const text=JSON.stringify(obj)
    for(const ws of controllers)if(ws!==exclude&&ws.readyState===1)ws.send(text)
  }
  function broadcastControllersRaw(text){
    for(const ws of controllers)if(ws.readyState===1)ws.send(text)
  }

  function isFocused(s){
    return Boolean(s&&s.focusedClients.size>0)
  }

  function status(){
    const now=performance.now()
    return {
      state,
      device:session?{
        id:session.id,
        driver:session.driver,
        brand:session.brand,
        name:session.name,
        native:session.native,
        layout:session.layout,
        zoneCount:session.zoneCount,
        canCalibrate:session.canCalibrate,
        canCheckZones:session.canCheckZones,
        handoff:session.handoff,
        points:session.points,
        live:true
      }:null,
      playing:session?session.player.snapshot(now)?.playing??true:false,
      focused:isFocused(session),
      persistInTray:session?session.persistInTray:false,
      activity:session?session.activityState:'off',
      audio:audioStatus,
      frames:session?session.frames:0,
      effect:session?session.player.snapshot(now):null,
      lastRelease
    }
  }

  function emitStatus(extra={}){
    broadcastControllers({type:'status',...status(),...extra})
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
    if(s.stopInput){
      emitStatus()
      return
    }
    s.activityState='starting'
    emitStatus()
    s.stopInput=startActivity(()=>{
      if(session!==s||state!=='streaming')return
      if(isFocused(s))return
      const now=performance.now()
      if(now-s.lastUiHitAt<90)return
      if(!s.player.hit(s.layout==='omen'?2:{x:.5,y:.5,slot:2},now,{source:'helper'}))return
      s.lastHelperHitAt=now
      const snap=s.player.snapshot(now)
      if(snap)broadcastControllers({type:'sync',effect:snap.effect,hitCount:snap.hitCount})
      draw(s)
    },()=>{
      if(session!==s||state!=='streaming')return
      s.activityState='on'
      broadcastControllersRaw('activity-ready')
      emitStatus()
    },()=>{
      if(session!==s)return
      s.stopInput=null
      s.activityState='error'
      broadcastControllersRaw('activity-error')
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
    const minInterval=s.minInterval||33
    const keepAlive=s.keepAlive||(s.native?1500:2500)
    if(elapsed>=minInterval&&(signature!==s.previous||elapsed>=keepAlive)){
      s.previous=signature
      s.sent=now
      if(s.native){
        s.ready=false
        s.worker.postMessage({type:'frame',colors})
      }else{
        try{
          bridge.send({id:s.id,colors})
          s.frames++
          if(s.frames===1||s.frames%16===0)broadcastControllersRaw('frames:'+s.frames)
          s.timer=setTimeout(()=>draw(s),minInterval)
        }catch(e){
          clearTimeout(s.timer)
          stopInput(s)
          session=null
          state='release_unconfirmed'
          lastRelease={ok:false,fallbackApplied:false,error:e.message,at:Date.now(),reason:'openrgb_error'}
          emitStatus({message:'OpenRGB stream stopped: '+e.message})
        }
      }
    }else{
      s.timer=setTimeout(()=>draw(s),signature===s.previous?30:Math.max(2,minInterval-elapsed))
    }
  }

  function start(id,meta={}){
    if(session)throw Error('Session already active')
    const nativeDesc=resolveNative(id,meta)
    const isOpenRgb=!nativeDesc&&bridge?.owns?.(id)
    if(!nativeDesc&&!isOpenRgb)throw Error('Scan again to connect keyboard')

    if(nativeDesc){
      if(native)native.close()
      else omen?.close()
      const worker=spawnWorker({
        driver:nativeDesc.driver,
        path:nativeDesc.path,
        meta:nativeDesc.meta||{}
      })
      const s={
        id,
        driver:nativeDesc.driver,
        brand:nativeDesc.brand||'Native',
        name:meta.name||nativeDesc.name,
        native:true,
        layout:nativeDesc.layout||'4',
        zoneCount:nativeDesc.zoneCount??4,
        canCalibrate:Boolean(nativeDesc.canCalibrate),
        canCheckZones:Boolean(nativeDesc.canCheckZones),
        handoff:nativeDesc.handoff||'',
        minInterval:nativeDesc.minInterval||33,
        keepAlive:nativeDesc.keepAlive||1500,
        points:nativeDesc.points||omenPoints,
        worker,
        player:renderer({
          native:true,
          layout:nativeDesc.layout||'4',
          points:nativeDesc.points||omenPoints,
          zoneCount:nativeDesc.zoneCount
        }),
        ready:false,
        previous:'',
        sent:-Infinity,
        timer:null,
        frames:0,
        focusedClients:new Set(),
        lastUiHitAt:-Infinity,
        lastHelperHitAt:-Infinity,
        persistInTray:false,
        stopInput:null,
        activityState:'off',
        audioEnabled:false,
        stopping:null
      }
      session=s
      state='streaming'
      lastRelease=null

      worker.on('message',msg=>{
        if(session!==s)return
        if(msg==='ready'||msg?.type==='ready'){
          if(!s.ready&&s.previous)s.frames++
          if(s.frames===1||s.frames%8===0)broadcastControllersRaw('frames:'+s.frames)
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
        lastRelease={ok:false,fallbackApplied:false,error:err.message,at:Date.now(),reason:'worker_error',handoff:s.handoff}
        emitStatus({message:s.name+' connection dropped. Release unconfirmed.',handoff:s.handoff})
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
          lastRelease={ok:false,fallbackApplied:false,error:'Worker exited unexpectedly',at:Date.now(),reason:'worker_exit',handoff:s.handoff}
          emitStatus({message:s.name+' worker stopped unexpectedly. Release unconfirmed.',handoff:s.handoff})
        }
      })
      emitStatus()
      return s
    }

    const info=bridge.info(id)
    const s={
      id,
      driver:'openrgb',
      brand:'OpenRGB',
      name:meta.name||info.name,
      native:false,
      layout:info.points.length<=4?String(info.points.length):'0',
      zoneCount:info.points.length<=8?info.points.length:0,
      canCalibrate:false,
      canCheckZones:false,
      handoff:'Reapply your previous lighting profile in OpenRGB if desired.',
      minInterval:33,
      keepAlive:2500,
      points:info.points,
      worker:null,
      player:renderer({native:false,layout:'0',points:info.points,zoneCount:info.points.length<=8?info.points.length:0}),
      ready:true,
      previous:'',
      sent:-Infinity,
      timer:null,
      frames:0,
      focusedClients:new Set(),
      lastUiHitAt:-Infinity,
      lastHelperHitAt:-Infinity,
      persistInTray:false,
      stopInput:null,
      activityState:'off',
      audioEnabled:false,
      stopping:null
    }
    session=s
    state='streaming'
    lastRelease=null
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
    s.audioEnabled=false
    syncAudioCapture()
    state='releasing'
    emitStatus({message:'Releasing '+s.name+'…'})
    const fallbackColor=validRgb(options.fallbackColor)?options.fallbackColor:undefined

    if(!s.native){
      let fallbackApplied=false,ok=true,error=null
      try{
        if(fallbackColor&&bridge?.owns?.(s.id)){
          bridge.send({id:s.id,colors:s.points.map(()=>fallbackColor)})
          fallbackApplied=true
        }
      }catch(e){
        ok=false;error=e.message
      }
      if(session===s)session=null
      state=ok?'released':'release_unconfirmed'
      lastRelease={ok,fallbackApplied,error,at:Date.now(),reason:options.reason||'stop'}
      emitStatus({
        message:ok
          ?(fallbackApplied
            ?'Stopped OpenRGB stream · Fallback static color sent. Reapply your profile in OpenRGB if desired.'
            :'Stopped OpenRGB stream · Reapply your previous profile in OpenRGB to restore lighting.')
          :'OpenRGB stop unconfirmed · '+(error||'Device disconnected.')
      })
      return Promise.resolve({state,ok,fallbackApplied,error})
    }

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
          reason:options.reason||'stop',
          handoff:s.handoff
        }
        emitStatus({
          message:result.ok
            ?(result.fallbackApplied
              ?`Released ${s.name} · Fallback static color sent.`
              :`Released ${s.name} · Control returned to device.`)
            :`Release unconfirmed (${s.name}) · `+(result.error||'No confirmation from HID driver.'),
          handoff:s.handoff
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

    client.on('message',raw=>{
      try{
        const msg=JSON.parse(raw)
        if(msg.type==='attach'){
          clearTimeout(auth)
          if(msg.role!=='preview'){
            controllers.add(client)
            sendJson(client,{type:'status',...status()})
          }
          return
        }
        if(msg.type==='audio-sub'){
          clearTimeout(auth)
          if(msg.enabled)audioSubs.add(client)
          else audioSubs.delete(client)
          syncAudioCapture()
          sendJson(client,{type:'audio-status',status:audioStatus})
          return
        }
        if(msg.type==='stop'){
          clearTimeout(auth)
          controllers.add(client)
          stop({fallbackColor:msg.fallbackColor,reason:'user_stop'})
          return
        }
        if(!session){
          if(!msg.id||(!resolveNative(msg.id)&&!bridge?.owns?.(msg.id)))return client.close()
          clearTimeout(auth)
          controllers.add(client)
          start(msg.id,{name:msg.name})
          return
        }
        clearTimeout(auth)
        controllers.add(client)
        if(msg.id&&session.id===msg.id){
          sendJson(client,{type:'status',...status()})
          return
        }
        if(state!=='streaming')return
        const now=performance.now()
        switch(msg.type){
          case 'effect':
            session.player.update(msg,now)
            session.audioEnabled=Boolean(msg.audio?.enabled)
            if(session.audioEnabled)session.player.setAudioState(sharedAudio)
            else session.player.setAudioState(null)
            syncAudioCapture()
            break
          case 'manual': session.player.setManual(msg.colors);break
          case 'hit':{
            const accepted=session.player.hit(
              Number.isFinite(msg.x)&&Number.isFinite(msg.y)?{x:msg.x,y:msg.y,slot:msg.slot}:msg.slot,
              now,
              {source:'ui',replaceRecentHelperMs:90}
            )
            if(accepted)session.lastUiHitAt=now
            const snap=session.player.snapshot(now)
            if(snap){
              sendJson(client,{type:'hit-ack',effect:snap.effect,hitCount:snap.hitCount})
              if(accepted)broadcastControllers({type:'sync',effect:snap.effect,hitCount:snap.hitCount},client)
            }
            break
          }
          case 'focus':{
            if(msg.focused===true){
              session.focusedClients.add(client)
              const snap=session.player.snapshot(now)
              if(snap)sendJson(client,{type:'sync',effect:snap.effect,hitCount:snap.hitCount})
            }else{
              session.focusedClients.delete(client)
            }
            break
          }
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
      const wasController=controllers.delete(client)
      clients.delete(client)
      audioSubs.delete(client)
      session?.focusedClients?.delete(client)
      if(wasController&&controllers.size===0&&session&&!session.persistInTray&&state==='streaming'){
        stop({reason:'ui_disconnect'})
      }else{
        syncAudioCapture()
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

export function attachPlayback(server,host,nativeOrOmen,bridge=null){
  const ws=new WebSocketServer({noServer:true,maxPayload:32768,perMessageDeflate:false})
  const opts=typeof nativeOrOmen?.get==='function'
    ?{native:nativeOrOmen,bridge}
    :{omen:nativeOrOmen,bridge}
  const manager=createSessionManager(opts)
  server.on('upgrade',(req,socket,head)=>{
    if(req.headers.host!==host||req.headers.origin!=='http://'+host||req.url!=='/live')
      return socket.destroy()
    ws.handleUpgrade(req,socket,head,client=>manager.attachClient(client))
  })
  return manager
}
