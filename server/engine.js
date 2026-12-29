import { scenarios } from '../src/scenarios.js'

export function requireValue(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}
export function clean(value, limit = 100) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : ''
}
export function profile(input) {
  const s = scenarios.find((x) => x.id === input?.id)
  requireValue(s, 'Choose an agent.')
  return {
    ...s,
    name: clean(input.name, 32) || s.name,
    business: clean(input.business, 64) || s.business,
    info: clean(input.info, 600) || s.info,
    address: clean(input.address, 100) || s.address,
    provider: input.provider === 'elevenlabs' ? 'elevenlabs' : 'local',
    localVoice: clean(input.localVoice, 24),
    voiceId: clean(input.voiceId, 100),
    speed: Number.isFinite(input.speed) ? input.speed : 1,
    website: clean(input.website, 180),
    greeting: clean(input.greeting, 250),
  }
}
export { greeting } from '../src/scenarios.js'

export const pretty = (stamp) =>
  new Date(stamp).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

function timeRequest(text) {
  const numbers = [
    'zero',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'twelve',
  ]
  text = text
    .replace(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?=\s*(?:[ap]\.?m|o[’']clock|$))/gi,
      (w) => String(numbers.indexOf(w)),
    )
    .replace(/(\d+)\s*o[’']clock/, '$1')
  const day = days.findIndex((d) => text.includes(d))
  const match =
    text.match(/(?:\bat\s+|\b)(\d{1,2})(?::(\d\d))?\s*([ap])\.?m\b/i) ||
    text.match(/\bat (\d{1,2})(?::(\d\d))?\b/) ||
    text.match(/^(\d{1,2})(?::(\d\d))?$/)
  let hour
  if (match) {
    hour = Number(match[1])
    if (match[3]) hour = (hour % 12) + (match[3] === 'p' ? 12 : 0)
    else if (hour < 8) hour += 12
    if (Number(match[2])) hour += Number(match[2]) / 60
  }
  return {
    day,
    hour,
    today: /\btoday|tonight/.test(text),
    tomorrow: text.includes('tomorrow'),
    period: text.match(/morning|afternoon|evening/)?.[0],
  }
}

export function freeSlots(s, busy, request = {}, now = Date.now()) {
  const result = []
  for (let i = 0; i < 21; i++) {
    const d = new Date(now)
    d.setDate(d.getDate() + i)
    if (
      s.closed.includes(d.getDay()) ||
      (request.day >= 0 && d.getDay() !== request.day) ||
      (request.today && i !== 0) ||
      (request.tomorrow && i !== 1)
    )
      continue
    for (const hour of s.times) {
      if (request.hour != null && request.hour !== hour) continue
      if (
        (request.period === 'morning' && hour >= 12) ||
        (request.period === 'afternoon' && (hour < 12 || hour >= 17)) ||
        (request.period === 'evening' && hour < 17)
      )
        continue
      d.setHours(hour, 0, 0, 0)
      if (+d > now && !busy.has(+d)) result.push(+d)
      if (result.length === 3) return result
    }
    if (result.length && (request.day >= 0 || request.hour != null)) break
  }
  return result
}

export function answer(call, message, busy, now = Date.now()) {
  const s = call.agent
  const t = message
    .toLowerCase()
    .replace(/[?!.,]+$/, '')
    .trim()
  const state = call.state
  const reply = (text, options = s.prompts, extra = {}) => ({ text, options, ...extra })
  const confirm = (slot) => {
    state.pending = slot
    return reply(
      `I have ${pretty(slot)} for your ${s.item}${state.party ? ' for ' + state.party : ''}. Shall I confirm it?`,
      ['Confirm booking', 'Choose another time'],
    )
  }
  if (/^(bye|goodbye|hang up|end (the )?call|that's all|that’s all)\b/.test(t))
    return reply('Thanks for calling ' + s.business + '. Have a great day!', [], { end: true })
  const accepts =
    /^(?:yes|sure|ok|okay|confirm|please do|sounds good|go ahead|book it|that works|yep|yeah|absolutely)(?:,? (?:the |my )?(?:please|booking|appointment|confirm|it|that|time|thanks|thank you|book it|go ahead))*$/.test(
      t,
    )
  if (state.pending && accepts) {
    const slot = state.pending
    state.pending = null
    if (!busy.has(slot) && slot > now) {
      call.state = {}
      return reply(
        `You’re booked for ${pretty(slot)} at ${s.business}. You can find the details under Bookings.`,
        ['Where are you located?', 'End call'],
        { book: slot, party: state.party },
      )
    }
    state.offers = freeSlots(s, busy, {}, now)
    return reply(
      'That time is no longer free. Try another time. ' + state.offers.map(pretty).join(', '),
      state.offers.map(pretty),
    )
  }
  if (/\b(cancel|never mind|nevermind|stop)\b/.test(t) || (state.pending && /^no( thanks)?$/.test(t))) {
    call.state = {}
    return reply('I’ve cleared the current request. To cancel a confirmed reservation, open Bookings.')
  }
  if (/\b(hours|open|close|closing|closed|opening)\b/.test(t))
    return reply(`We’re open ${s.hours}. Would you like to book a ${s.item}?`, [
      s.prompts[0],
      'Where are you located?',
    ])
  if (/\b(where|located|location|address|directions|find you)\b/.test(t))
    return reply('You’ll find us at ' + s.address + '.')
  if (/\b(website|site|url)\b/.test(t))
    return reply(
      s.website
        ? 'Our website is ' + s.website
        : 'There’s no website listed. I can tell you about our services here.',
    )
  if (
    /\b(menu|offer|services|cost|price|pricing|tell me about|do you do|bring|insurance|loft|listing|rent|parking|special|vegan|gluten|how much|new patient|available properties)\b/.test(
      t,
    ) &&
    !/\b(book|reserve|schedule)\b/.test(t)
  )
    return reply(s.info, [s.prompts[0], 'Where are you located?'])
  if (/\b(who are you|your name)\b/.test(t))
    return reply(
      `I’m ${s.name}, an AI assistant at ${s.business}. I can answer questions and book a ${s.item}.`,
    )
  if (/^(hello|hey|hi|good morning|good afternoon)$/.test(t))
    return reply(`Hello! Can I help you book a ${s.item} or answer a question?`)
  if (/^thank/.test(t))
    return reply('You’re welcome! Is there anything else I can help with?', ['End call', s.prompts[0]])
  const selected = state.offers?.find((slot) => pretty(slot).toLowerCase() === t)
  const ordinal = t.match(/\b(first|second|third|1st|2nd|3rd|option [123])\b/)?.[0]
  const index =
    ordinal &&
    ['first', 'second', 'third', '1st', '2nd', '3rd', 'option 1', 'option 2', 'option 3'].indexOf(
      ordinal,
    ) % 3
  if (selected || (ordinal && state.offers?.[index])) return confirm(selected || state.offers[index])

  const book =
    /\b(appointments?|slots?|book|booking|reserve|reservations?|availability|available|schedule|viewing|visit|consultation|table|tour|meet|cleaning|exam)\b/.test(
      t,
    )
  const another = /\b(another|different|other|later|instead|change)\b/.test(t)
  const party =
    s.id === 'dining' && (book || state.needParty || /party of/.test(t))
      ? t.match(
          /(?:party of |for |^)(\d{1,2}|one|two|three|four|five|six|seven|eight)\b(?!\s*(?:[ap]\.?m|:))/,
        )
      : null
  const request = timeRequest(party ? t.replace(party[0], '') : t)
  const hasDate = request.day >= 0 || request.today || request.tomorrow
  const hasTime = hasDate || request.hour != null || request.period
  if (party) {
    const people =
      Number(party[1]) ||
      ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'].indexOf(party[1])
    state.party = people >= 1 && people <= 8 ? people : null
  }
  if (book || hasTime || another || state.needParty || accepts || party) {
    if (s.id === 'dining' && !state.party) {
      state.needParty = true
      if (hasTime) state.request = request
      return reply('How many guests? I can book a table for up to eight people.', [
        'For 2',
        'For 4',
        'For 6',
      ])
    }
    if (!hasDate && request.hour != null && state.offers?.length) {
      const choice = state.offers.find((n) => new Date(n).getHours() === request.hour)
      if (choice) return confirm(choice)
      const day = new Date(state.offers[0])
      if (state.offers.every((n) => new Date(n).toDateString() === day.toDateString()))
        request.day = day.getDay()
    }
    if (another && !hasTime && state.offers) state.offers.forEach((x) => busy.add(x))
    state.pending = null
    let slots = freeSlots(s, busy, (hasTime ? request : state.request) || {}, now)
    state.needParty = false
    state.request = null
    const matched = slots.length > 0
    if (!matched) slots = freeSlots(s, busy, {}, now)
    const revising = state.offers?.length || /actually|instead|rather|change/.test(t)
    state.offers = slots
    if (!slots.length)
      return reply('There are no open slots in the next three weeks. Please check back later.')
    if (matched && slots.length === 1) return confirm(slots[0])
    const choices = slots.map(pretty)
    if (s.id === 'reception' && matched && hasDate && !request.period && request.hour == null) {
      const day = request.tomorrow
        ? 'tomorrow'
        : request.today
          ? 'today'
          : new Date(slots[0]).toLocaleDateString('en-US', { weekday: 'long' })
      const exact = request.day >= 0 ? days[request.day] : ''
      if (!exact || new Date(slots[0]).getTime() - now < 7 * 86400000)
        return reply(
          revising
            ? `Sure, I can do ${day}. What time would you like?`
            : `Of course! What time works best for you ${day}?`,
          choices,
        )
    }
    const sameDay = slots.every(
      (slot) => new Date(slot).toDateString() === new Date(slots[0]).toDateString(),
    )
    const times = sameDay ? choices.map((c, i) => (i ? c.split(', ').at(-1) : c)) : choices
    const spoken = new Intl.ListFormat('en-US', { type: 'disjunction' }).format(times)
    return reply(
      (matched ? (revising ? 'Sure, I can offer ' : 'I have ') : 'That time isn’t available. I have ') +
        spoken +
        '. Which works best?',
      choices,
    )
  }
  return reply(
    `I can help with ${s.item} bookings, hours, directions and services at ${s.business}. What would you like to know?`,
    s.prompts,
    { fallback: true },
  )
}
