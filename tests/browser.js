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
const server = spawn(process.execPath, ['server/main.js'], {
  env: {
    ...process.env,
    PORT: String(port),
    VOXLINE_DB: ':memory:',
    VOXLINE_PHONE: 'off',
    VOXLINE_AI: 'off',
    VOXLINE_PREWARM: 'off',
    ELEVENLABS_API_KEY: '',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const url = 'http://127.0.0.1:' + port
let browser
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('Server exited before listening')
    }),
  ])
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const see = (t) => page.getByText(t, { exact: true }).first().waitFor()
  const say = async (t) => {
    await page.getByLabel('Message', { exact: true }).fill(t)
    await click('Send message')
  }
  await page.goto(url)
  await click('Mute agent')
  await click('Agent settings')
  await page.getByLabel('Agent name').fill('Lena')
  await page.getByLabel('Business name').fill('My Studio')
  await click('Save changes')
  await page.reload()
  await see('Lena')
  await click('Mute agent')
  await click('Start call')
  await see('My Studio, this is Lena. How can I help you today?')
  await say('What are your hours?')
  await page.getByText(/We’re open/).waitFor()
  await page.reload()
  await click('Mute agent')
  await page.getByText(/We’re open/).waitFor()
  await click('Book an appointment')
  await page.getByText(/Which works best/).waitFor()
  await page.locator('.prompts button').first().click()
  await click('Choose another time')
  await page
    .getByText(/Which works best/)
    .last()
    .waitFor()
  await button('Choose another time').waitFor({ state: 'detached' })
  await page.locator('.prompts button').first().click()
  await click('Confirm booking')
  await page.getByText(/You’re booked/).waitFor()
  await page.locator('.hangup').click()
  await see('Call saved')
  await page.locator('nav').getByText('Call history').click()
  await page.getByLabel('Search').fill('not found')
  await see('No results')
  await page.getByLabel('Search').fill('hours')
  await page.locator('.record').click()
  const getFile = async (label) => {
    const [download] = await Promise.all([page.waitForEvent('download'), click(label)])
    return readFile(await download.path(), 'utf8')
  }
  assert.match(await getFile('Export report'), /Lena — You’re booked/)
  await click('Delete call')
  await page.locator('dialog').last().getByText('Delete call', { exact: true }).click()
  await see('No results')
  await click('Bookings')
  await see('Add to calendar')
  assert.match(await getFile('Add to calendar'), /SUMMARY:My Studio/)
  await click('Cancel booking')
  await page.locator('dialog').getByText('Cancel booking', { exact: true }).click()
  await see('No bookings yet')
  console.log(
    'Browser call, settings, reload, transcript search, report, deletion, calendar and cancellation passed.',
  )
  await click('Playground')
  await page.setViewportSize({ width: 375, height: 812 })
  await click('Restaurant')
  await click('Try by phone')
  await page.getByLabel('Phone number').fill('+1 202 555 0104')
  await page.getByLabel('Name', { exact: true }).fill('Kai Lane')
  await page.getByLabel('Email', { exact: true }).fill('kai@example.com')
  await page.locator('summary').click()
  await page.getByLabel('Business name').fill('Bistro')
  await click('Get preview code')
  const code = await page.locator('dialog strong').innerText()
  await page.getByLabel('Six-digit code').fill('000000')
  await click('Start preview')
  await see('Incorrect code. Please try again.')
  await page.getByLabel('Six-digit code').fill(code)
  await click('Start preview')
  await page.getByText(/Hi Kai.*Bistro/).waitFor()
  await click('Reserve a table')
  await click('For 4')
  await page.getByText(/Which works best/).waitFor()
  await page.locator('.prompts button').first().click()
  await page.getByText(/table for 4/).waitFor()
  await click('Confirm booking')
  await page.getByText(/You’re booked/).waitFor()
  await page.locator('.prompts').getByText('End call').click()
  await see('Call saved')
  for (const width of [320, 390, 768, 920, 1280, 1600]) {
    await page.setViewportSize({ width, height: 840 })
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
      'width ' + width,
    )
  }
  console.log('Mobile callback, invalid and valid codes, party size, booking and layout checks passed.')
  const voice = await browser.newPage()
  voice.setDefaultTimeout(5000)
  voice.on('pageerror', (e) => errors.push(e.message))
  const spoken = []
  const voices = {
    connected: true,
    preferred: '',
    voices: [
      { id: 'firstID', name: 'First voice', gender: 'female', accent: 'american' },
      { id: 'secondID', name: 'Second voice', gender: 'male', accent: 'english' },
    ],
  }
  await voice.route('**/api/voices', (route) => route.fulfill({ json: voices }))
  // Valid silent MPEG frames exercise Chrome's actual media pipeline.
  const frame = Buffer.alloc(417)
  frame.set([255, 251, 144, 100])
  const audio = Buffer.concat(Array(54).fill(frame))
  await voice.route('**/api/speech', (route) => {
    spoken.push(route.request().postDataJSON())
    return route.fulfill({ contentType: 'audio/mpeg', body: audio })
  })
  await voice.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        setTimeout(
          () =>
            this.onresult({ results: [{ isFinal: true, 0: { transcript: 'Where are you located?' } }] }),
          100,
        )
      }
      abort() {}
    }
    window.speechSynthesis.speak = () => {
      throw Error('Unexpected browser voice')
    }
  })
  await voice.goto(url)
  await voice.getByRole('button', { name: 'Agent settings' }).click()
  await voice.getByLabel('Speech engine').selectOption('elevenlabs')
  await voice.getByLabel('Hands-free mode', { exact: false }).uncheck()
  await voice.getByLabel('ElevenLabs API key').fill('test-only-not-a-real-key')
  await voice.getByRole('button', { name: 'Connect', exact: true }).click()
  await voice.getByLabel('ElevenLabs voice', { exact: true }).selectOption('secondID')
  await voice.getByText('Preview', { exact: true }).click()
  await voice.getByText('Speaking', { exact: true }).waitFor()
  await voice.getByRole('button', { name: 'Stop', exact: true }).click()
  await voice.getByText('Save changes').click()
  assert.equal(
    await voice.evaluate(() => JSON.stringify(localStorage).includes('test-only-not-a-real-key')),
    false,
  )
  await voice.getByText('Start call').click()
  await voice.getByText('Speaking', { exact: true }).waitFor()
  await voice.getByRole('button', { name: 'Speak', exact: true }).click()
  await voice.getByText(/You’ll find us at/).waitFor()
  await voice.getByText('Speaking', { exact: true }).waitFor()
  await voice.getByText('Connected', { exact: true }).waitFor()
  assert.equal(spoken.length, 3)
  assert.ok(spoken.every((x) => x.agent.voiceId === 'secondID'))
  assert.match(spoken[2].text, /You’ll find us at/)
  console.log(
    'ElevenLabs selection, preview, streamed MP3 playback, interruption and spoken reply passed with test audio.',
  )
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.kill()
}
