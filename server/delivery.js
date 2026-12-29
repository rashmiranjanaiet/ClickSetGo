// Shape spoken language only. Display strings and appointment timestamps stay intact.
const dates = new Intl.DateTimeFormat('en-US', { weekday: 'long' })
const months = new Intl.DateTimeFormat('en-US', { month: 'long' })
const dayNames = Array.from({ length: 7 }, (_, i) => dates.format(new Date(2026, 0, 4 + i)))
const monthNames = Array.from({ length: 12 }, (_, i) => months.format(new Date(2026, i, 1)))
const ordinal = (n) =>
  n + ([11, 12, 13].includes(+n) ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')
const hours = [
  'twelve',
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
const speakers = ['serena', 'vivian', 'ryan', 'aiden', 'sohee', 'ono_anna', 'uncle_fu', 'eric', 'dylan']
const presets = { reception: 'vivian', dining: 'ryan', realty: 'serena', clinic: 'sohee' }

export function spokenText(input) {
  return input
    .replace(
      /\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat), (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), /g,
      (_, day, month, n) =>
        dayNames.find((d) => d.startsWith(day)) +
        ', ' +
        monthNames.find((m) => m.startsWith(month)) +
        ' ' +
        ordinal(n) +
        ', at ',
    )
    .replace(
      /\b(1[0-2]|[1-9])(?::00)?\s*([AP])M\b/g,
      (_, h, m) => hours[+h] + ' ' + m.toLowerCase() + '.m.',
    )
    .replace(/\$([0-9,]*\d)/g, (_, price) => price.replaceAll(',', '') + ' dollars')
    .replace(/ & /g, ' and ')
    .replace(/\.{2}(?!\.)/g, '.')
    .replaceAll('’', "'")
    .replace(/\s+/g, ' ')
    .trim()
}

export function delivery(text, agent = {}, cue = '') {
  const speaker = speakers.includes(agent.localVoice) ? agent.localVoice : presets[agent.id] || 'serena'
  const style =
    {
      dining: 'A friendly restaurant host, relaxed and welcoming.',
      clinic: 'A calm, reassuring front desk professional.',
      realty: 'A personable, knowledgeable property assistant.',
      reception: 'Warm, confident receptionist.',
    }[agent.id] || 'A warm receptionist.'
  const feeling = /unavailable|isn’t available|isn't available|no longer free|no open|sorry/i.test(text)
    ? 'Sound understanding, then gently offer an alternative.'
    : /booked for|confirmed/i.test(text)
      ? 'Sound pleased. Emphasize the date and time, then settle into a reassuring finish.'
      : /actually|instead|change|different|rather|reschedule/i.test(String(cue))
        ? 'Easygoing and reassuring. Gently stress the change.'
        : /thanks for calling|^hi[!, ]/i.test(text)
          ? 'Friendly and relaxed, with a hint of a smile.'
          : /\?$/.test(text)
            ? 'Ask naturally, with genuine interest.'
            : 'Speak directly to one person. Let the last phrase fall gently.'
  const pace =
    agent.speed < 0.85
      ? 'Slow, measured pace.'
      : agent.speed < 0.98
        ? 'Slightly slower pace.'
        : agent.speed > 1.12
          ? 'Brisk but clear.'
          : agent.speed > 1.02
            ? 'Slightly quicker pace.'
            : 'Smooth, quick conversational pace.'
  const instruction = `Native speaker of American English. ${style} ${feeling} ${pace}`
  const phrases = []
  let remaining = spokenText(text)
  // Keep the full context for ordinary turns. Split long answers at clauses.
  while (remaining.length > 230) {
    const prefix = remaining.slice(0, 225)
    const mark = [...prefix.matchAll(/(?:[!?;]|(?<![ap]\.m)\.)\s+(?=[A-Z])/g)].at(-1)?.index
    const comma = prefix.lastIndexOf(', ')
    const at = mark > 55 ? mark + 1 : comma > 75 ? comma + 1 : prefix.lastIndexOf(' ', 216)
    const n = at > 50 ? at : 225
    phrases.push(remaining.slice(0, n).trim())
    remaining = remaining.slice(n).trim()
  }
  phrases.push(remaining)
  return { speaker, instruction, phrases }
}
