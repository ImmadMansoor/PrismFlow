import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const compiledExe=fileURLToPath(new URL('./bin/KeyboardActivity.exe',import.meta.url))
const toolsDir=fileURLToPath(new URL('./tools/',import.meta.url))

// The helper's lifetime is tied to the parent's stdin pipe and this session.
// It emits only a ready notification or an anonymous key-down activity pulse.
export function activity(pulse,ready,failed){
  const useCompiled=existsSync(compiledExe)
  const child=useCompiled
    ?spawn(compiledExe,[],{windowsHide:true,stdio:['pipe','pipe','ignore']})
    :spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "Add-Type -Path './KeyboardActivity.cs' -ReferencedAssemblies System.Windows.Forms -ErrorAction Stop; [KeyboardActivity]::Run()"],
      {cwd:toolsDir,windowsHide:true,stdio:['pipe','pipe','ignore']})
  let closed=false
  const timeout=setTimeout(fail,useCompiled?4000:9000)
  function stop(){
    if(closed)return
    closed=true
    clearTimeout(timeout)
    try{child.stdin.end()}catch{}
    if(child.exitCode===null)try{child.kill()}catch{}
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
