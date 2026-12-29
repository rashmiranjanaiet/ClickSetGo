import test from 'node:test'
import assert from 'node:assert/strict'
import { delivery, spokenText } from '../server/delivery.js'
import { answer, profile } from '../server/engine.js'

test('Aria remembers a day change and waits for confirmation', () => {
  const call = { agent: profile({ id: 'reception' }), state: {} }
  const turn = (t) => answer(call, t, new Set(), +new Date(2026, 11, 14, 8))
  assert.match(turn('Can I book an appointment tomorrow?').text, /tomorrow\?/)
  assert.match(turn('Actually, can we make it Friday?').text, /Friday/)
  const choice = turn('How about two p.m.?')
  assert.match(choice.text, /Fri.*2:00 PM/)
  assert.equal(choice.book, undefined)
  assert.equal(new Date(turn('yes').book).getDay(), 5)
})

test('spoken dates, business names and prices do not alter the stored transcript', () => {
  assert.equal(
    spokenText('Fri, Jan 8, 10:00 AM at Olive & Oak.'),
    'Friday, January 8th, at ten a.m. at Olive and Oak.',
  )
  assert.equal(spokenText('It costs $2,100.'), 'It costs 2100 dollars.')
})

test('turn intent changes expression but preserves speaker and phrase context', () => {
  const agent = { id: 'reception' }
  const neutral = delivery('How can I help?', agent)
  const change = delivery('Sure. Would Friday work?', agent, 'Actually, Friday instead.')
  assert.equal(neutral.speaker, change.speaker)
  assert.notEqual(neutral.instruction, change.instruction)
  assert.equal(change.phrases.length, 1)
  assert.ok(
    delivery('This is a whole sentence about booking an appointment. '.repeat(10), agent).phrases.every(
      (s) => s.endsWith('.'),
    ),
  )
})
