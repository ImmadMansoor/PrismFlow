import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const compiledExe = fileURLToPath(new URL('./bin/AudioBeat.exe', import.meta.url))
const toolsDir = fileURLToPath(new URL('./tools/', import.meta.url))

export function parseAudioLine(line){
  if(typeof line !== 'string' || !line.startsWith('a ')) return null
  const parts = line.trim().split(' ')
  if(parts.length < 7) return null
  const level = Number(parts[1])
  const bass = Number(parts[2])
  const mid = Number(parts[3])
  const high = Number(parts[4])
  const beat = parts[5] === '1'
  const bands = parts[6].split(',').map(Number)
  if(![level, bass, mid, high].every(Number.isFinite) || bands.length !== 8 || !bands.every(Number.isFinite)){
    return null
  }
  return {level, bass, mid, high, beat, bands}
}

// Local WASAPI loopback audio telemetry bridge.
// Lifetime is tied to stdin EOF so closing PrismFlow or disabling Audio Sync terminates it cleanly.
export function startAudioCapture(onSample, ready, failed){
  const useCompiled = existsSync(compiledExe)
  const child = useCompiled
    ? spawn(compiledExe, [], {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']})
    : spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      "Add-Type -Path './AudioBeat.cs' -ErrorAction Stop; [AudioBeat]::Run()"
    ], {cwd: toolsDir, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']})

  let closed = false
  const timeout = setTimeout(fail, useCompiled ? 5000 : 12000)

  function stop(){
    if(closed) return
    closed = true
    clearTimeout(timeout)
    try{ child.stdin.end() }catch{}
    if(child.exitCode === null) try{ child.kill() }catch{}
  }
  function fail(){
    if(closed) return
    stop()
    failed?.()
  }

  child.on('error', fail)
  child.stdin.on('error', fail)
  child.on('exit', fail)
  createInterface({input: child.stdout}).on('line', line => {
    if(closed) return
    if(line === 'ready'){
      clearTimeout(timeout)
      ready?.()
      return
    }
    const sample = parseAudioLine(line)
    if(sample) onSample(sample)
  })
  return stop
}
