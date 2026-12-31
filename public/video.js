import {sampleVideo} from './engine.js'
const $=id=>document.getElementById(id)
const video=document.querySelector('video'), canvas=$('corners'), ctx=canvas.getContext('2d')
const buffer=document.createElement('canvas'), reader=buffer.getContext('2d',{willReadFrequently:true})
let points=[],transform,frame,stamp=-1
function redraw(){
  ctx.drawImage(video,0,0,canvas.width,canvas.height)
  ctx.strokeStyle=ctx.fillStyle='#73ffcd'
  ctx.lineWidth=3
  ctx.beginPath()
  for(const [x,y] of points)ctx.lineTo(x*canvas.width,y*canvas.height)
  if(points.length===4)ctx.closePath()
  ctx.stroke()
  for(const [x,y] of points){
    ctx.beginPath();ctx.arc(x*canvas.width,y*canvas.height,6,0,Math.PI*2);ctx.fill()
  }
  const names=['top left (Esc)','top right','bottom right','bottom left']
  let valid=false
  if(points.length===4){
    const turns=points.map(([x,y],i)=>{
      const [a,b]=points[(i+1)%4],[c,d]=points[(i+2)%4]
      return (a-x)*(d-y)-(b-y)*(c-x)
    })
    valid=turns.every(v=>v>.001)||turns.every(v=>v<-.001)
  }
  $('step').textContent=points.length<4?'Click the keyboard’s '+names[points.length]+' corner. Use the slider to find a clear frame.':valid?'Ready. Keep the camera still for best results.':'Invalid corners. Start over and go around the keyboard in order.'
  $('use').disabled=!valid
}
canvas.onclick=e=>{
  if(points.length<4)points.push([e.offsetX/canvas.clientWidth,e.offsetY/canvas.clientHeight])
  redraw()
}
$('clear').onclick=()=>{points=[];redraw()}
$('seek').oninput=()=>{video.currentTime=video.duration*$('seek').value/1000}
video.onseeked=()=>{if($('crop').open)redraw()}
export function releaseVideo(){
  const url=video.getAttribute('src')
  video.onloadeddata=video.onerror=null
  if(url){
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
  frame=transform=null
  stamp=-1
  points=[]
  canvas.width=canvas.height=buffer.width=buffer.height=0
}
export function importVideo(file,onReady){
  releaseVideo()
  video.onerror=()=>{
    releaseVideo()
    $('info').textContent='This video could not be decoded. Try an H.264 MP4 or WebM.'
  }
  video.onloadeddata=()=>{
    points=[];stamp=-1
    canvas.width=700
    canvas.height=Math.round(700*video.videoHeight/video.videoWidth)
    buffer.width=240
    buffer.height=Math.round(240*video.videoHeight/video.videoWidth)
    $('seek').value=0
    $('crop').showModal()
    redraw()
  }
  $('crop').onclose=()=>{
    canvas.width=canvas.height=0
    if(!transform)releaseVideo()
  }
  $('use').onclick=()=>{
    transform=PerspT([0,0,1,0,1,1,0,1],points.flat())
    $('crop').close()
    onReady()
  }
  video.src=URL.createObjectURL(file)
}
export function videoColor(x,y,span){
  if(!transform||!video.videoWidth||!buffer.width)return [0,0,0]
  if(stamp!==video.currentTime){
    stamp=video.currentTime
    reader.drawImage(video,0,0,buffer.width,buffer.height)
    frame=reader.getImageData(0,0,buffer.width,buffer.height).data
  }
  return sampleVideo(frame,buffer.width,buffer.height,transform,x,y,span)
}
export {video}
