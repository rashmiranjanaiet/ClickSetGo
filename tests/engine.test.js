import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answer, freeSlots, profile, pretty } from '../server/engine.js'
import { createStore } from '../server/store.js'
import { makePhone } from '../server/phone.js'
import { scenarios } from '../src/scenarios.js'
import twilio from 'twilio'
const monday = +new Date(2026, 11, 14, 8, 0)
function conversation(id = 'reception') {
  const call = { agent: profile({ id }), state: {} }
  return (text) => answer(call, text, new Set(), monday)
}
test('all scenario prompts return appropriate options or information', () => {
  for (const s of scenarios) {
    const say = conversation(s.id)
    const response = say(s.prompts[0])
    assert.equal(response.options.length, 3)
    const info = say(s.prompts[1])
    assert.ok(info.text.includes(s.id === 'reception' ? s.hours : s.info))
  }
})
test('availability respects closed days, exclusions, hours and past times', () => {
  const agent = profile({ id: 'reception' })
  const friday = +new Date(2026, 11, 18, 15, 30)
  assert.equal(freeSlots(agent, new Set(), { tomorrow: true }, friday).length, 0)
  const [first, second] = freeSlots(agent, new Set(), {}, friday)
  assert.equal(new Date(first).getHours(), 16)
  assert.equal(new Date(second).getDay(), 1)
  assert.equal(freeSlots(agent, new Set([first]), {}, friday)[0], second)
})
test('follow-up hour keeps the day and confirmation is explicit', () => {
  const say = conversation()
  const times = say('Book me an appointment Thursday')
  assert.match(times.options[0], /^Thu/)
  assert.match(say('How about 10 AM?').text, /Thu.*10:00 AM/)
  assert.equal(say('yes but change to 11 am').book, undefined)
  assert.equal(say('no').book, undefined)
  assert.equal(say('yes').book, undefined)
  say('Thursday at 2 pm')
  const ok = say('Yes, please.')
  assert.match(pretty(ok.book), /Thu.*2:00 PM/)
  assert.equal(say('confirm').book, undefined)
})
test('restaurant collects guest count and retains requested time', () => {
  const say = conversation('dining')
  assert.match(say('table tomorrow at 7 pm').text, /guests/)
  assert.match(say('for 10').text, /guests/)
  assert.match(say('4').text, /Tue.*7:00 PM.*for 4/)
  assert.equal(say('confirm booking').party, 4)
  assert.match(say('reserve a table for two tomorrow at 6 pm').text, /Tue.*6:00 PM.*for 2/)
})
test('two callers cannot book one slot and cancellation releases it', async (t) => {
  const db = createStore(':memory:')
  t.after(db.close)
  const a = db.start({ id: 'reception' }),
    b = db.start({ id: 'reception' })
  const offer = await db.turn(a.id, 'book')
  await db.turn(b.id, 'book')
  for (const c of [a, b]) await db.turn(c.id, offer.options[0])
  assert.equal(db.bookings().length, 0)
  await db.turn(a.id, 'confirm booking')
  const lost = await db.turn(b.id, 'yes')
  assert.match(lost.messages.at(-1).text, /no longer free/)
  assert.equal(db.bookings().length, 1)
  db.end(a.id)
  await assert.rejects(db.turn(a.id, 'hello'), { status: 409 })
  db.remove(a.id)
  assert.equal(db.history().length, 1)
  db.cancel(db.bookings()[0].id)
  assert.equal((await db.turn(b.id, 'book')).options[0], offer.options[0])
})
test('transcript survives server restart and retains timestamps', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'voxline-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'data.sqlite')
  let db = createStore(path)
  const { id } = db.start({ id: 'clinic' })
  await db.turn(id, 'What should I bring?')
  const before = db.end(id)
  db.close()
  db = createStore(path)
  t.after(db.close)
  assert.deepEqual(db.get(id), before)
})
const details = {
  agent: { id: 'reception', business: 'Willow' },
  name: 'Alex Lee',
  phone: '+12025550104',
  email: 'alex@example.com',
}
test('local preview validates, rejects incorrect codes and consumes the right one once', async (t) => {
  const db = createStore(':memory:')
  t.after(db.close)
  const phone = makePhone(db, {})
  await assert.rejects(phone.request({ ...details, email: 'no' }), { status: 400 })
  const { id, preview } = await phone.request(details)
  await assert.rejects(phone.confirm({ id, code: '000000' }), { status: 400 })
  const c = await phone.confirm({ id, code: preview })
  assert.equal(c.channel, 'preview')
  assert.match(c.messages[0].text, /Alex.*Willow/)
  await assert.rejects(phone.confirm({ id, code: preview }), { status: 400 })
})
test('phone mode with a stub provider requires consent, matches the test number and serves signed hooks', async (t) => {
  const db = createStore(':memory:')
  t.after(db.close)
  const origin = 'https://example.com'
  const env = {
    VOXLINE_PHONE: 'on',
    CALLBACK_TO: details.phone,
    TWILIO_FROM: '+12025550123',
    TWILIO_ACCOUNT_SID: 'test',
    TWILIO_AUTH_TOKEN: 'fictional',
    TWILIO_VERIFY_SID: 'test',
    PUBLIC_WEBHOOK_ORIGIN: origin,
  }
  let requests = 0
  const fake = {
    verify: {
      v2: {
        services: () => ({
          verifications: {
            create: () => {
              requests++
            },
          },
          verificationChecks: { create: () => ({ status: 'approved' }) },
        }),
      },
    },
    calls: { create: () => ({ sid: 'mock-call' }) },
  }
  const spoken = []
  const speech = {
    options: async () => ({ connected: true }),
    speak: async (text) => {
      spoken.push(text)
      return new Response('fake audio').body
    },
  }
  const phone = makePhone(db, env, fake, speech)
  await assert.rejects(phone.request(details))
  await assert.rejects(phone.request({ ...details, phone: '+12025550100', consent: true }))
  const { id, preview } = await phone.request({ ...details, consent: true })
  assert.equal(preview, null)
  assert.equal(requests, 1)
  const call = await phone.confirm({ id, code: '123456' })
  const payload = { SpeechResult: 'What are your hours?', CallSid: 'mock-call' }
  await assert.rejects(phone.hook(call.id, 'voice', '', payload), { status: 403 })
  const signature = twilio.getExpectedTwilioSignature(
    env.TWILIO_AUTH_TOKEN,
    origin + '/hooks/' + call.id + '/voice',
    payload,
  )
  const response = await phone.hook(call.id, 'voice', signature, payload)
  assert.match(response, /<Gather/)
  assert.doesNotMatch(response, /<Say/)
  const token = response.match(/hooks\/audio\/([a-f0-9-]+)\.mp3/)[1]
  assert.equal((await phone.audio(token)).toString(), 'fake audio')
  await phone.audio(token)
  assert.equal(spoken.length, 1)
  assert.match(spoken[0], /9 AM/)
  await assert.rejects(phone.audio('unknown'), { status: 404 })
  assert.equal(db.get(call.id).messages.length, 3)
})
test('optional model answers a free-form question without controlling bookings', async (t) => {
  const db = createStore(':memory:', true)
  t.after(db.close)
  const call = db.start(
    { id: 'realty' },
    { name: 'Guest', phone: '+12025550100', email: 'guest@example.com' },
  )
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      output: [
        {
          type: 'message',
          content: [
            { type: 'output_text', text: 'What would you like to know about the neighborhood?' },
          ],
        },
      ],
    }),
  )
  const c = await db.turn(call.id, 'Is it quiet there?')
  assert.match(c.messages.at(-1).text, /neighborhood/)
  const body = JSON.parse(mock.mock.calls[0].arguments[1].body)
  assert.equal(body.store, false)
  assert.doesNotMatch(JSON.stringify(body), /guest@example|12025550100/)
  await db.turn(call.id, 'Schedule a viewing')
  assert.equal(mock.mock.callCount(), 1)
  assert.equal(db.bookings().length, 0)
})
test('unavailable optional model falls back to the local assistant', async (t) => {
  const db = createStore(':memory:', true)
  t.after(db.close)
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('offline')
  })
  const c = await db.turn(db.start({ id: 'clinic' }).id, 'Something else?')
  assert.match(c.messages.at(-1).text, /I can help/)
})
