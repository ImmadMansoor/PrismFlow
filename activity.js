import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

// The helper's lifetime is tied to the parent's stdin pipe and this session.
// It can emit only a ready notification or an anonymous activity pulse.
export function activity(pulse,ready,failed){
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "Add-Type -Path './KeyboardActivity.cs' -ReferencedAssemblies System.Windows.Forms -ErrorAction Stop; [KeyboardActivity]::Run()"],
    {cwd:fileURLToPath(new URL('./tools/',import.meta.url)),windowsHide:true,stdio:['pipe','pipe','ignore']})
  let closed=false
  const timeout=setTimeout(fail,9000)
  function stop(){
    if(closed)return
    closed=true
    clearTimeout(timeout)
    child.stdin.end()
    if(child.exitCode===null)child.kill()
  }
  function fail(){
    if(closed)return
    stop()
    failed()
  }
  child.on('error',fail)
  child.stdin.on('error',fail)
  child.on('exit',fail)
  createInterface({input:child.stdout}).on('line',line=>{
    if(closed)return
    if(line==='ready'){clearTimeout(timeout);ready()}
    if(line==='pulse')pulse()
  })
  return stop
}
