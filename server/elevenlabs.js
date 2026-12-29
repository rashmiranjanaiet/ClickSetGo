import { requireValue } from './engine.js'

const base = 'https://api.elevenlabs.io'
const voiceId = /^[A-Za-z0-9_-]{5,100}$/
export function speed(value) {
  return Number.isFinite(value) ? Math.max(0.7, Math.min(1.2, value)) : 1
}

// The key is held by the local server, outside of agent profiles and call records.
export function createSpeech(env = process.env, request = fetch) {
  let key = env.ELEVENLABS_API_KEY?.trim() || ''
  let voices = []
  const preferred = env.ELEVENLABS_VOICE_ID?.trim()
  const model = env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_flash_v2_5'
  async function query(path, credentials, init) {
    let result
    try {
      result = await request(base + path, {
        ...init,
        headers: { 'xi-api-key': credentials, 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: init.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(25000)])
          : AbortSignal.timeout(12000),
      })
    } catch {
      requireValue(false, 'Cannot reach ElevenLabs. Check your connection and try again.', 502)
    }
    if (!result.ok) {
      const detail = (await result.json().catch(() => null))?.detail
      const message =
        detail?.status === 'quota_exceeded' || detail?.code === 'quota_exceeded'
          ? 'Your ElevenLabs account is out of credits.'
          : detail?.status === 'missing_permissions' || result.status === 403
            ? 'Give your ElevenLabs key Voices read and Text to Speech access.'
            : result.status === 401
              ? 'ElevenLabs rejected the API key. Check your key and permissions.'
              : result.status === 429
                ? 'ElevenLabs is busy. Try again in a moment.'
                : 'ElevenLabs could not complete this request. Check the selected voice and model.'
      requireValue(false, message, 502)
    }
    return result
  }
  async function connect(candidate) {
    const next = candidate?.trim()
    requireValue(next && !/\s/.test(next) && next.length <= 512, 'Enter a valid ElevenLabs key.')
    const collected = new Map()
    const pages = new Set()
    let token = ''
    do {
      pages.add(token)
      const suffix = token ? '&next_page_token=' + encodeURIComponent(token) : ''
      const data = await (
        await query('/v2/voices?page_size=100' + suffix, next, { method: 'GET' })
      ).json()
      for (const v of data.voices || []) collected.set(v.voice_id, v)
      token = data.has_more ? data.next_page_token : ''
    } while (token && !pages.has(token))
    const list = [...collected.values()]
      .filter((v) => voiceId.test(v.voice_id))
      .map((v) => ({
        id: v.voice_id,
        name: v.name || v.voice_id,
        accent: v.labels?.accent || '',
        gender: v.labels?.gender || '',
        conversational: /conversational|conversation|assistant/i.test(v.labels?.use_case || v.name),
      }))
    requireValue(list.length, 'Add a voice to My Voices in ElevenLabs, then reconnect.', 422)
    list.sort(
      (a, b) => Number(b.conversational) - Number(a.conversational) || a.name.localeCompare(b.name),
    )
    voices = list
    key = next
    return status()
  }
  function status() {
    return { connected: !!key, voices, preferred: voices.find((v) => v.id === preferred)?.id || '' }
  }
  async function options() {
    if (key && !voices.length) {
      if (voiceId.test(preferred || ''))
        voices = [
          { id: preferred, name: 'Configured voice', gender: '', accent: '', conversational: true },
        ]
      else await connect(key)
    }
    return status()
  }
  async function speak(text, agent, signal) {
    requireValue(key, 'Connect ElevenLabs in Agent settings first.', 409)
    requireValue(typeof text === 'string' && text.trim() && text.length <= 1200, 'Invalid speech text.')
    await options()
    const voice =
      voices.find((v) => v.id === agent?.voiceId) ||
      voices.find((v) => v.id === preferred) ||
      voices.find((v) => v.gender === (agent?.id === 'dining' ? 'male' : 'female')) ||
      voices[0]
    const response = await query(
      '/v1/text-to-speech/' + voice.id + '/stream?output_format=mp3_44100_128',
      key,
      {
        method: 'POST',
        signal,
        body: JSON.stringify({
          text,
          model_id: model,
          voice_settings: {
            stability: 0.4,
            similarity_boost: 0.78,
            speed: speed(agent?.speed),
          },
        }),
      },
    )
    requireValue(
      response.body && response.headers.get('content-type')?.startsWith('audio/'),
      'ElevenLabs returned no audio.',
      502,
    )
    return response.body
  }
  return {
    status,
    options,
    speak,
    connect,
    disconnect() {
      key = ''
      voices = []
      return status()
    },
  }
}
