import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createSpeech } from './elevenlabs.js'
import { createServer } from 'node:http'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { extname, resolve, sep } from 'node:path'
import { createStore } from './store.js'
import { makePhone } from './phone.js'
import { greeting, profile, requireValue } from './engine.js'
import { createLocalSpeech } from './local-speech.js'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
if (existsSync('.env')) process.loadEnvFile('.env')
const port = Number(process.env.PORT || 4173)
const dev = process.argv.includes('--dev')
const ai = process.env.VOXLINE_AI === 'on' && !!process.env.OPENAI_API_KEY
const path = process.env.VOXLINE_DB || '.data/playground.sqlite'
if (path.startsWith('.data/')) mkdirSync('.data', { recursive: true, mode: 0o700 })
const store = createStore(path, ai)
const speech = createSpeech()
const local = createLocalSpeech()
const phone = makePhone(store, process.env, null, speech, local)
const aria = profile({ id: 'reception' })
process.on('exit', () => local.close())
const mime = {
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.html': 'text/html',
}
async function read(req) {
  let text = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    text += chunk
    requireValue(text.length < 32768, 'Request too large.', 413)
  }
  return text
}
async function api(method, route, data) {
  const match = route.match(/^\/api\/(calls|bookings)\/([0-9a-f-]+)(?:\/(turn|end))?$/)
  if (method === 'GET' && route === '/api/config')
    return {
      live: phone.live,
      ai,
      elevenLabs: speech.status().connected,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }
  if (method === 'GET' && route === '/api/voices') return speech.options()
  if (method === 'POST' && route === '/api/voices') {
    requireValue(typeof data.key === 'string', 'Enter your ElevenLabs API key.')
    return speech.connect(data.key)
  }
  if (method === 'DELETE' && route === '/api/voices') return speech.disconnect()
  if (method === 'GET' && route === '/api/history')
    return { calls: store.history(), bookings: store.bookings() }
  if (method === 'POST' && route === '/api/calls') return store.start(data.agent)
  if (method === 'POST' && route === '/api/code') return phone.request(data)
  if (method === 'POST' && route === '/api/verify') return phone.confirm(data)
  if (match) {
    const [, kind, id, action] = match
    if (kind === 'calls') {
      if (method === 'GET' && !action) return store.get(id)
      if (method === 'POST' && action === 'end') return phone.hangup(id)
      if (method === 'POST' && action === 'turn') {
        requireValue(store.get(id).channel !== 'phone', 'Speak on the phone instead.')
        return store.turn(id, data.text)
      }
      if (method === 'DELETE' && !action) {
        store.remove(id)
        return {}
      }
    }
    if (kind === 'bookings' && method === 'DELETE' && !action) {
      store.cancel(id)
      return {}
    }
  }
  requireValue(false, 'Unknown request.', 404)
}
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Cache-Control', 'no-store')
  const json = (value, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  try {
    const route = new URL(req.url, 'http://127.0.0.1').pathname
    const clip = route.match(/^\/hooks\/audio\/([0-9a-f-]+)\.(mp3|wav)$/)
    if (clip && req.method === 'GET') {
      const bytes = await phone.audio(clip[1])
      res.writeHead(200, {
        'Content-Type': clip[2] === 'wav' ? 'audio/wav' : 'audio/mpeg',
        'Content-Length': bytes.length,
      })
      return res.end(bytes)
    }
    const hook = route.match(/^\/hooks\/([0-9a-f-]+)\/(voice|status)$/)
    if (hook && req.method === 'POST') {
      const payload = Object.fromEntries(new URLSearchParams(await read(req)))
      const xml = await phone.hook(hook[1], hook[2], req.headers['x-twilio-signature'], payload)
      res.writeHead(200, { 'Content-Type': 'text/xml' })
      return res.end(xml)
    }
    requireValue(
      ['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host),
      'Use the local address.',
      403,
    )
    requireValue(
      !req.headers.origin || req.headers.origin === 'http://' + req.headers.host,
      'Local requests only.',
      403,
    )
    if (route.startsWith('/api/')) {
      let data = {}
      if (req.method === 'POST') {
        requireValue(req.headers['content-type']?.startsWith('application/json'), 'Expected JSON.', 415)
        try {
          data = JSON.parse(await read(req))
        } catch {
          requireValue(false, 'Invalid JSON.')
        }
        requireValue(data && typeof data === 'object', 'Invalid content.')
      }
      if (route === '/api/speech' && req.method === 'POST') {
        const controller = new AbortController()
        res.on('close', () => controller.abort())
        const cloud = data.agent?.provider === 'elevenlabs'
        const stream = cloud
          ? await speech.speak(data.text, data.agent, controller.signal)
          : await local.speak(data.text, data.agent || {}, controller.signal, data.cue)
        res.writeHead(200, {
          'Content-Type': cloud ? 'audio/mpeg' : 'audio/pcm; rate=24000; channels=1',
        })
        return await pipeline(Readable.fromWeb(stream), res)
      }
      return json(await api(req.method, route, data))
    }
    if (vite) return vite.middlewares(req, res)
    const file = resolve('dist', '.' + (route === '/' ? '/index.html' : route))
    const type = mime[extname(file)]
    requireValue(file.startsWith(resolve('dist') + sep) && type, 'Not found.', 404)
    const buf = await readFile(file)
    res.writeHead(200, { 'Content-Type': type })
    res.end(buf)
  } catch (e) {
    if (res.destroyed || res.headersSent) return res.destroy()
    if (e.status && !e.code) json({ error: e.message }, e.status)
    else if (e.code === 'ENOENT') json({ error: 'File not found. Run npm run build first.' }, 404)
    else
      json({ error: 'The service could not complete the request. Check your local configuration.' }, 502)
  }
})
const vite = dev
  ? await (await import('vite')).createServer({ server: { middlewareMode: true, hmr: { server } } })
  : null
server.listen(port, '127.0.0.1', () => {
  if (process.env.VOXLINE_PREWARM !== 'off') local.prime(greeting(aria), aria)
  console.log(`Voxline running at http://127.0.0.1:${port}`)
})
