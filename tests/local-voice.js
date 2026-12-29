import { writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { createLocalSpeech, wav } from '../server/local-speech.js'
import { greeting, profile } from '../server/engine.js'

const voice = createLocalSpeech()
const agent = profile({ id: 'reception' })
const dir = '.data/voice-tests'
mkdirSync(dir, { recursive: true })
const metrics = []
async function sample(name, text, localVoice = '', cue = '') {
  const begin = performance.now()
  const chunks = []
  let firstMs, firstVoicedMs
  for await (const chunk of await voice.speak(text, { ...agent, localVoice }, undefined, cue)) {
    firstMs ??= performance.now() - begin
    const samples = new Int16Array(chunk.buffer, chunk.byteOffset, chunk.length / 2)
    if (samples.some((x) => Math.abs(x) > 500)) firstVoicedMs ??= performance.now() - begin
    chunks.push(chunk)
  }
  const totalMs = performance.now() - begin
  const pcm = Buffer.concat(chunks)
  const durationMs = pcm.length / 48
  const { pid, last } = voice.status()
  const rssMiB = Math.round(Number(execFileSync('ps', ['-p', String(pid), '-o', 'rss='])) / 1024)
  assert.ok(durationMs > 500 && firstVoicedMs != null, 'No audible speech')
  const result = {
    name,
    firstMs: Math.round(firstMs),
    firstVoicedMs: Math.round(firstVoicedMs),
    totalMs: Math.round(totalMs),
    durationMs: Math.round(durationMs),
    rssMiB,
    peakMLXMiB: last.peak_mb,
  }
  console.log(JSON.stringify(result))
  metrics.push(result)
  writeFileSync(dir + '/' + name + '.wav', wav(pcm))
  return pcm
}

try {
  const hello = await sample('greeting', greeting(agent))
  assert.deepEqual(await sample('cached', greeting(agent)), hello)
  await sample('tomorrow', 'Of course! What time works best for you tomorrow?')
  await sample(
    'friday',
    'Sure, I can do Friday. What time would you like?',
    '',
    'Actually, can we make it Friday?',
  )
  await sample('confirmation', 'You’re booked for Fri, Jan 8, 10:00 AM at Luma Studio.')
  const cancel = new AbortController()
  const stream = await voice.speak(
    'Let me check what other times might be available for you later this week.',
    agent,
    cancel.signal,
  )
  const reader = stream.getReader()
  await reader.read()
  const start = performance.now()
  cancel.abort()
  await assert.rejects(reader.read(), { name: 'AbortError' })
  console.log('Reader canceled in', Math.round(performance.now() - start), 'ms')
  await sample('recovery', 'No problem. Would the afternoon be better?')
  if (process.argv.includes('--compare')) {
    for (const name of ['vivian', 'sohee']) await sample(name, greeting(agent), name)
  }
  writeFileSync(dir + '/timings.json', JSON.stringify(metrics, null, 2))
} finally {
  voice.close()
}
