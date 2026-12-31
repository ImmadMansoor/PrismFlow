// One protocol for synchronous manual frames and asynchronous streams.
// Yield each HID operation so the next report runs only after the previous
// write completes. Rejections go back through the driver's own catch/finally.
export function runReports(sequence){
  function advance(step){
    while(!step.done){
      const value=step.value
      if(value && typeof value.then==='function'){
        return value.then(
          result=>advance(sequence.next(result)),
          error=>advance(sequence.throw(error))
        )
      }
      step=sequence.next(value)
    }
    return step.value
  }
  return advance(sequence.next())
}

export function reportDriver({send,close}){
  return {
    send:colors=>runReports(send(colors)),
    close:options=>runReports(close(options))
  }
}
