// One hardware clock for the call. Schedule adjacent PCM buffers at sample
// boundaries instead of waiting for a playback-ended event between packets.
let context: AudioContext | undefined

export function unlockAudio() {
  if (!context || context.state === 'closed') context = new AudioContext({ latencyHint: 'interactive' })
  if (context.state === 'suspended') void context.resume()
  return context
}

export function closeAudio() {
  if (context && context.state !== 'closed') void context.close()
  context = undefined
}

export async function playPCM(response: Response, signal: AbortSignal, playing: () => void) {
  const ctx = unlockAudio()
  const rate = 24000
  const reader = response.body!.getReader()
  const sources = new Set<AudioBufferSourceNode>()
  let next = 0,
    started = false
  let pending = new Uint8Array(0)
  let resolveEnd!: () => void
  const finished = new Promise<void>((r) => (resolveEnd = r))
  let eof = false
  function stop() {
    for (const source of sources) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    sources.clear()
    resolveEnd()
    void reader.cancel().catch(() => {})
  }
  signal.throwIfAborted()
  signal.addEventListener('abort', stop, { once: true })
  try {
    while (true) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      const bytes = new Uint8Array(pending.length + (value?.length || 0))
      bytes.set(pending)
      if (value) bytes.set(value, pending.length)
      const samples = Math.floor(bytes.length / 2)
      if (!done && samples < (started ? 960 : 1440)) {
        pending = bytes
        continue
      }
      if (samples) {
        const buffer = ctx.createBuffer(1, samples, rate)
        const pcm = new Int16Array(bytes.buffer, 0, samples)
        const channel = buffer.getChannelData(0)
        for (let i = 0; i < samples; i++) channel[i] = pcm[i] / 32768
        const source = ctx.createBufferSource()
        source.buffer = buffer
        source.connect(ctx.destination)
        sources.add(source)
        source.onended = () => {
          source.disconnect()
          sources.delete(source)
          if (eof && !sources.size) resolveEnd()
        }
        next = Math.max(next, ctx.currentTime + (started ? 0.008 : 0.055))
        source.start(next)
        next += buffer.duration
        if (!started) {
          started = true
          playing()
        }
      }
      if (done) break
      pending = bytes.slice(samples * 2)
    }
    eof = true
    if (!started) throw new Error('Local speech returned no samples.')
    if (sources.size) await finished
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
    reader.releaseLock()
  }
}
