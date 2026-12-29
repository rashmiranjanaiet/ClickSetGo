import test from 'node:test'
import assert from 'node:assert/strict'
import { createSpeech } from '../server/elevenlabs.js'

test('missing API key keeps text mode available without attempting speech', async () => {
  const speech = createSpeech({}, () => assert.fail())
  assert.equal((await speech.options()).connected, false)
  await assert.rejects(speech.speak('Welcome', {}), { status: 409 })
})
test('voice selection, settings, and response streaming keep the session key server-side', async () => {
  const calls = []
  const speech = createSpeech({}, async (url, options) => {
    calls.push({ url, options })
    if (url.endsWith('/v2/voices?page_size=100'))
      return Response.json({
        voices: [
          { voice_id: 'FirstVoice', name: 'First', labels: { gender: 'female' } },
          {
            voice_id: 'SecondVoice',
            name: 'Second',
            labels: { gender: 'female', use_case: 'conversational' },
          },
        ],
      })
    return new Response('test mp3 bytes', { headers: { 'Content-Type': 'audio/mpeg' } })
  })
  const settings = await speech.connect('key-for-tests')
  assert.equal(settings.voices[0].id, 'SecondVoice')
  assert.equal(JSON.stringify(settings).includes('key-for-tests'), false)
  const bytes = await speech.speak('Hello', { voiceId: 'FirstVoice', speed: 1.4 })
  assert.equal(await new Response(bytes).text(), 'test mp3 bytes')
  const request = calls[1]
  assert.equal(
    request.url,
    'https://api.elevenlabs.io/v1/text-to-speech/FirstVoice/stream?output_format=mp3_44100_128',
  )
  assert.equal(request.options.headers['xi-api-key'], 'key-for-tests')
  const body = JSON.parse(request.options.body)
  assert.equal(body.model_id, 'eleven_flash_v2_5')
  assert.equal(body.voice_settings.speed, 1.2)
  assert.equal(body.text, 'Hello')
  assert.equal(speech.disconnect().connected, false)
  await assert.rejects(speech.speak('Hello', {}), { status: 409 })
})
test('restricted keys can use a single configured voice and errors never expose provider secrets', async () => {
  const speech = createSpeech(
    { ELEVENLABS_API_KEY: 'test-key', ELEVENLABS_VOICE_ID: 'customID' },
    async (url) => {
      assert.match(url, /customID/)
      return Response.json(
        { detail: { status: 'quota_exceeded', message: 'sensitive' } },
        { status: 401 },
      )
    },
  )
  await assert.rejects(speech.speak('Hi', {}), { message: 'Your ElevenLabs account is out of credits.' })
})
