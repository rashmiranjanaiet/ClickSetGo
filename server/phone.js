import twilio from 'twilio'
import { wav } from './local-speech.js'
import { randomUUID, randomInt } from 'node:crypto'
import { clean, requireValue, profile } from './engine.js'

export function makePhone(store, env = process.env, provider = null, speech = null, local = null) {
  const {
    TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN,
    TWILIO_VERIFY_SID,
    TWILIO_FROM,
    PUBLIC_WEBHOOK_ORIGIN,
    CALLBACK_TO,
  } = env
  const live = env.VOXLINE_PHONE === 'on'
  if (
    live &&
    !(
      TWILIO_ACCOUNT_SID &&
      TWILIO_AUTH_TOKEN &&
      TWILIO_VERIFY_SID &&
      TWILIO_FROM &&
      /^https:\/\/[\w.-]+$/.test(PUBLIC_WEBHOOK_ORIGIN || '') &&
      /^\+[1-9]\d{7,14}$/.test(CALLBACK_TO || '')
    )
  )
    throw new Error('Check the phone settings in .env.example before enabling phone mode.')
  const client = live
    ? provider || twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, { timeout: 10000 })
    : null
  const verify = client?.verify.v2.services(TWILIO_VERIFY_SID)
  const pending = new Map()
  let cooldown = 0
  const url = (id, step) => PUBLIC_WEBHOOK_ORIGIN + '/hooks/' + id + '/' + step

  // Twilio retrieves a short-lived, unguessable clip. Only a verified call
  // webhook can enqueue one, and retries share the same generation.
  const clips = new Map()
  function clip(text, agent) {
    const token = randomUUID()
    const device = !!local && agent.provider !== 'elevenlabs'
    clips.set(token, { text, agent, device })
    setTimeout(() => clips.delete(token), 90000).unref()
    return PUBLIC_WEBHOOK_ORIGIN + '/hooks/audio/' + token + (device ? '.wav' : '.mp3')
  }
  async function audio(token) {
    const entry = clips.get(token)
    requireValue(entry, 'Audio expired.', 404)
    entry.bytes ??= (entry.device ? local : speech)
      .speak(entry.text, entry.agent)
      .then(async (stream) => Buffer.from(await new Response(stream).arrayBuffer()))
    return entry.device ? wav(await entry.bytes) : entry.bytes
  }

  async function request(data) {
    const name = clean(data.name, 60),
      email = clean(data.email, 160)
    const phone = clean(data.phone, 30).replace(/[ ()-]/g, '')
    requireValue(
      name && /^\S+@[^\s@]+\.[^\s@]+$/.test(email) && /^\+?[1-9]\d{7,14}$/.test(phone),
      'Enter your name, a valid email and phone number.',
    )
    const agent = profile(data.agent)
    if (live) {
      if (local && agent.provider !== 'elevenlabs')
        requireValue(local.installed(), 'Install the local voice model first.', 409)
      else
        requireValue(
          (await speech?.options())?.connected,
          'Connect ElevenLabs before requesting a phone call.',
          409,
        )
      requireValue(
        data.consent === true,
        'Consent is required to send a verification text and place this call.',
      )
      requireValue(phone === CALLBACK_TO, 'Only the configured test number can receive a call.')
      requireValue(Date.now() > cooldown, 'Please wait a minute before requesting another code.', 429)
      cooldown = Date.now() + 60000
      await verify.verifications.create({ to: phone, channel: 'sms' })
    }
    const id = randomUUID(),
      code = live ? null : String(randomInt(100000, 1000000))
    for (const [key, x] of pending)
      if (x.expiry < Date.now() || x.contact.phone === phone) pending.delete(key)
    pending.set(id, {
      code,
      contact: { name, email, phone, consent: live },
      agent,
      expiry: Date.now() + 300000,
      tries: 0,
    })
    return { id, preview: code }
  }
  async function confirm({ id, code }) {
    const p = pending.get(id)
    requireValue(p && p.expiry > Date.now() && p.tries < 5, 'Code expired. Request a new code.')
    requireValue(!p.checking && /^\d{6}$/.test(code), 'Enter six digits.')
    p.tries++
    p.checking = true
    try {
      const ok = live
        ? (await verify.verificationChecks.create({ to: p.contact.phone, code })).status === 'approved'
        : p.code === code
      requireValue(ok && pending.get(id) === p, 'Incorrect code. Please try again.')
      pending.delete(id)
    } finally {
      p.checking = false
    }
    const call = store.start(p.agent, p.contact, live ? 'phone' : 'preview')
    if (!live) return call
    try {
      const result = await client.calls.create({
        to: p.contact.phone,
        from: TWILIO_FROM,
        url: url(call.id, 'voice'),
        statusCallback: url(call.id, 'status'),
        timeLimit: 600,
      })
      return store.save({ ...store.get(call.id), sid: result.sid })
    } catch (e) {
      store.end(call.id, 'Call failed')
      throw e
    }
  }
  async function hook(id, step, signature, body) {
    requireValue(
      live && signature && twilio.validateRequest(TWILIO_AUTH_TOKEN, signature, url(id, step), body),
      'Invalid callback.',
      403,
    )
    let call = store.get(id)
    requireValue(call.channel === 'phone' && body.CallSid === call.sid, 'Unknown phone call.', 403)
    const xml = new twilio.twiml.VoiceResponse()
    if (step === 'status') {
      store.end(id, body.CallStatus)
    } else if (!call.ended) {
      if (body.SpeechResult) call = await store.turn(id, body.SpeechResult)
      else if (call.prompted) {
        store.end(id, 'No speech detected')
        xml.play(clip('Thanks for calling. Goodbye.', call.agent))
        xml.hangup()
        return xml.toString()
      } else store.save({ ...call, prompted: true })
      const text = call.messages.at(-1).text
      if (call.ended) xml.play(clip(text, call.agent))
      else {
        xml
          .gather({
            input: 'speech',
            action: url(id, 'voice'),
            method: 'POST',
            timeout: 8,
            speechTimeout: 'auto',
            actionOnEmptyResult: true,
            language: 'en-US',
          })
          .play(clip(text, call.agent))
      }
    }
    xml.hangup()
    return xml.toString()
  }
  return {
    live,
    audio,
    request,
    confirm,
    hook,
    async hangup(id) {
      const call = store.get(id)
      if (call.channel === 'phone' && !call.ended) {
        requireValue(client && call.sid, 'Phone service is unavailable.', 503)
        await client.calls(call.sid).update({ status: 'completed' })
      }
      return store.end(id)
    },
  }
}
