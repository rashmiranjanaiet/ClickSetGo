// End-to-end test on a disposable database. It feeds a recorded neural
// utterance into an actual Web Audio input without opening a hardware mic.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const free = createServer().listen(0, '127.0.0.1')
await once(free, 'listening')
const port = free.address().port
free.close()
const url = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['server/main.js'], {
  env: {
    ...process.env,
    PORT: String(port),
    VOXLINE_DB: ':memory:',
    VOXLINE_PHONE: 'off',
    VOXLINE_AI: 'off',
    VOXLINE_PREWARM: 'on',
    ELEVENLABS_API_KEY: '',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
let browser
try {
  await once(server.stdout, 'data')
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const input = await readFile('.data/voice-tests/tomorrow.wav')
  await page.route('**/caller.wav', (route) => route.fulfill({ body: input, contentType: 'audio/wav' }))
  await page.addInitScript(() => {
    const starts = [],
      stops = []
    window.stats = { starts, stops }
    const original = AudioBufferSourceNode.prototype.start
    const stop = AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.start = function (t, ...args) {
      if (!this.caller) {
        const first = this.buffer.getChannelData(0).findIndex((x) => Math.abs(x) > 0.015)
        starts.push({
          at: performance.now() + 1000 * (t - this.context.currentTime),
          onset: first < 0 ? null : (first * 1000) / this.buffer.sampleRate,
          time: t,
          len: this.buffer.duration,
        })
      }
      return original.call(this, t, ...args)
    }
    AudioBufferSourceNode.prototype.stop = function (...args) {
      stops.push(performance.now())
      return stop.apply(this, args)
    }
    window.SpeechRecognition = class {
      start(track) {
        window.recognizing = track.readyState === 'live'
        window.receive = (text) =>
          this.onresult({ results: [{ isFinal: true, 0: { transcript: text } }] })
      }
      abort() {
        window.recognizing = false
      }
    }
    navigator.mediaDevices.getUserMedia = async ({ audio }) => {
      window.constraints = audio
      const ctx = new AudioContext()
      const stream = ctx.createMediaStreamDestination()
      const source = ctx.createBufferSource()
      source.caller = true
      source.buffer = await ctx.decodeAudioData(await (await fetch('/caller.wav')).arrayBuffer())
      source.connect(stream)
      const pcm = source.buffer.getChannelData(0)
      window.interrupt = () => {
        window.interruptedAt =
          performance.now() +
          (1000 * pcm.findIndex((x) => Math.abs(x) > 0.025)) / source.buffer.sampleRate
        source.start()
      }
      return stream.stream
    }
  })
  await page.goto(url)
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.waitForFunction(() => !document.querySelector('.call')?.disabled)
  await page.evaluate(() => {
    window.begin = performance.now()
    document.querySelector('.call').click()
  })
  await page.waitForFunction(() => window.stats.starts.length > 0)
  console.log(
    'Cold startup including model load (ms)',
    Math.round(await page.evaluate(() => window.stats.starts[0].at - window.begin)),
  )
  await page.locator('.status').filter({ hasText: 'Connected' }).waitFor()
  await button('Speak').click()
  await page.waitForFunction(() => window.recognizing)
  const result = await page.evaluate(async () => {
    window.stats.starts.length = 0
    window.stats.stops.length = 0
    // Supply only a recognized text result. Audio and VAD are real.
    return window.constraints
  })
  assert.ok(result.noiseSuppression && result.echoCancellation)
  await page.evaluate(() => {
    window.begin = performance.now()
    window.receive('What are your hours?')
  })
  await page.waitForFunction(
    () => window.stats.starts.length >= 2 && window.stats.starts.some((s) => s.onset != null),
  )
  const stats = await page.evaluate(() =>
    window.stats.starts.map((s) => ({ ...s, ms: s.at - window.begin })),
  )
  console.log('Warm recognized turn to scheduled audio (ms)', Math.round(stats[0].ms))
  const firstSpeech = stats.find((s) => s.onset != null)
  console.log(
    'Warm recognized turn to first voiced sample (ms)',
    Math.round(firstSpeech.ms + firstSpeech.onset),
  )
  assert.ok(
    Math.abs(stats[1].time - stats[0].time - stats[0].len) < 0.005,
    'Gap between adjacent audio packets',
  )
  await page.evaluate(() => window.interrupt())
  await page.waitForFunction(() => window.stats.stops.length > 0, null, { timeout: 3000 })
  const delay = await page.evaluate(() => window.stats.stops[0] - window.interruptedAt)
  console.log('Voice activity to source stop (ms)', Math.round(delay))
  assert.ok(delay >= 0 && delay < 700)
  await button('End call').click()
  await page.getByText('Call saved').waitFor()
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.kill()
}
