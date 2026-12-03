// B53: a hook's next.signal aborts when the engine gives up on it - the person interrupted, a
// hook above settled first, its budget ran out (a ui.render hook whose $ calls held it 30 s in
// all, on a slow host). The engine has gone on by then, and a hook still running 5 s later is
// counted as an overrun: two in a row and the host stops the hooks worker as a runaway, every
// plugin's hooks with it ("ops-board ignored its signal 2 times in a row").
//
// honoured settles the hook the moment its signal aborts, rejecting with the signal's reason
// (what the engine already reported); otherwise it settles as the work does. The work itself
// runs on unawaited - its answer is no one's by then - and its own late failure is swallowed.
export function honour<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  if (signal.aborted) {
    work.catch(() => {})
    return Promise.reject(signal.reason)
  }
  return new Promise<T>((resolve, reject) => {
    const quit = () => reject(signal.reason)
    signal.addEventListener('abort', quit, { once: true })
    work.then(
      v => { signal.removeEventListener('abort', quit); resolve(v) },
      err => { signal.removeEventListener('abort', quit); reject(err) },
    )
  })
}

// The hook's body as a thunk: on(..., ($, e, next) => honoured(next.signal, async () => { ... })).
export function honoured<T>(signal: AbortSignal, body: () => Promise<T>): Promise<T> {
  return honour(signal, body())
}
