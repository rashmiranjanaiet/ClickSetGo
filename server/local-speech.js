import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { requireValue } from './engine.js'
import { delivery } from './delivery.js'

const cwd = fileURLToPath(new URL('..', import.meta.url))
const python = cwd + '.venv/bin/python'
const weights = cwd + '.data/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit/'
const limit = 8 * 1024 * 1024
export function createLocalSpeech() {
  const cache = new Map()
  const jobs = new Map()
  let bytes = 0,
    seq = 0,
    worker = null,
    timer,
    warm,
    last = null,
    ready = false
  const installed = () =>
    existsSync(python) &&
    existsSync(weights + 'model.safetensors') &&
    existsSync(weights + 'speech_tokenizer/model.safetensors')

  function remember(key, parts) {
    if (!parts.length) return
    const data = Buffer.concat(parts)
    if (data.length > limit / 4) return
    bytes -= cache.get(key)?.length || 0
    cache.set(key, data)
    bytes += data.length
    while (bytes > limit || cache.size > 32) {
      const oldest = cache.keys().next().value
      bytes -= cache.get(oldest).length
      cache.delete(oldest)
    }
  }

  function release() {
    clearTimeout(timer)
    if (!jobs.size && worker) timer = setTimeout(close, 15 * 60_000).unref()
  }
  function finish(job, error) {
    if (!jobs.delete(job.id)) return
    if (warm === job) warm = null
    clearTimeout(job.timeout)
    job.signal?.removeEventListener('abort', job.cancel)
    if (error) {
      job.reject(error)
      job.output.error(error)
    } else {
      remember(job.key, job.parts)
      job.output.close()
    }
    release()
  }
  function start() {
    if (worker) return
    requireValue(installed(), 'Local speech model is not installed. Run the Voxline speech setup.', 503)
    const child = spawn(python, ['-u', 'speech/worker.py'], {
      cwd,
      stdio: ['pipe', 'pipe', 'inherit'],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
        LANG: 'en_US.UTF-8',
        OMP_NUM_THREADS: '1',
        VECLIB_MAXIMUM_THREADS: '1',
        HF_HUB_OFFLINE: '1',
        TRANSFORMERS_VERBOSITY: 'error',
      },
    })
    worker = child
    child.stdin.on('error', () => child.kill())
    child.on('error', (err) => console.error('Local speech launch failed:', err.message))
    child.once('close', () => {
      if (worker !== child) return
      worker = null
      ready = false
      for (const job of jobs.values())
        finish(job, new Error('Local speech worker stopped. Try the call again.'))
    })
    createInterface({ input: child.stdout }).on('line', (line) => {
      let data
      try {
        data = JSON.parse(line)
      } catch {
        return
      }
      if (data.ready) {
        ready = true
        return
      }
      const job = jobs.get(data.id)
      if (!job) return
      if (data.pcm) {
        const chunk = Buffer.from(data.pcm, 'base64')
        job.parts.push(chunk)
        job.output.enqueue(chunk)
        if (job.parts.length === 1) job.resolve(job.stream)
      } else if (data.done) {
        last = data
        finish(job, job.parts.length ? null : new Error('Local speech returned no audio.'))
      } else if (data.error)
        finish(job, new Error('Local speech generation failed. Check the server log.'))
    })
  }

  async function speak(text, agent, signal, cue = '', prewarm = false) {
    signal?.throwIfAborted()
    requireValue(typeof text === 'string' && text.trim() && text.length <= 1200, 'Invalid speech text.')
    const params = delivery(text, agent, cue)
    const key = JSON.stringify(params)
    if (warm) {
      if (warm.key === key) {
        // Claim the queued greeting, including any packets already generated.
        const queued = warm
        warm = null
        queued.signal = signal
        signal?.addEventListener('abort', queued.cancel, { once: true })
        return queued.promise
      }
      warm.cancel()
    }
    if (cache.has(key)) {
      const pcm = cache.get(key)
      cache.delete(key)
      cache.set(key, pcm)
      release()
      return new ReadableStream({
        start(c) {
          c.enqueue(pcm)
          c.close()
        },
      })
    }
    requireValue(jobs.size < 4, 'Local speech is busy. Please try again.', 429)
    start()
    clearTimeout(timer)
    const { promise, resolve, reject } = Promise.withResolvers()
    const id = ++seq
    const job = { id, key, signal, promise, resolve, reject, parts: [] }
    if (prewarm) warm = job
    job.cancel = () => {
      if (!jobs.has(id)) return
      worker?.stdin.write(JSON.stringify({ cancel: id }) + '\n')
      finish(job, new DOMException('Speech interrupted', 'AbortError'))
    }
    job.stream = new ReadableStream({
      start(c) {
        job.output = c
      },
      cancel() {
        job.cancel()
      },
    })
    job.timeout = setTimeout(() => {
      job.cancel()
      worker?.kill()
    }, 120000).unref()
    jobs.set(id, job)
    signal?.addEventListener('abort', job.cancel, { once: true })
    worker.stdin.write(JSON.stringify({ id, ...params }) + '\n')
    return promise
  }
  function prime(text, agent) {
    if (!installed() || warm || jobs.size) return
    speak(text, agent, undefined, '', true).catch((e) => {
      if (e.name !== 'AbortError') console.error(e.message)
    })
  }
  function close() {
    for (const job of jobs.values()) job.cancel()
    clearTimeout(timer)
    worker?.stdin.end()
    worker = null
    ready = false
    cache.clear()
    bytes = 0
  }
  return {
    speak,
    prime,
    close,
    installed,
    status: () => ({ ready, pid: worker?.pid, queued: jobs.size, cacheBytes: bytes, last }),
  }
}

export function wav(pcm) {
  const h = Buffer.alloc(44)
  h.write('RIFF')
  h.writeUInt32LE(pcm.length + 36, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(24000, 24)
  h.writeUInt32LE(48000, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}
