export const scenarios = [
  {
    id: 'reception',
    label: 'Receptionist',
    name: 'Aria',
    role: 'AI receptionist',
    business: 'Luma Studio',
    item: 'consultation',
    hours: '9 AM to 5 PM, Monday through Friday',
    address: '42 Willow Street, Portland',
    times: [9, 10, 11, 13, 14, 15, 16],
    closed: [0, 6],
    info: 'We design visual identities and websites. A 30-minute introductory consultation is free.',
    prompts: ['Book an appointment', 'What are your hours?'],
  },
  {
    id: 'dining',
    label: 'Restaurant',
    name: 'Milo',
    role: 'Reservation host',
    business: 'Olive & Oak',
    item: 'table',
    hours: '5 PM to 10 PM, Tuesday through Sunday',
    address: '16 Pearl Street, Portland',
    times: [17, 18, 19, 20, 21],
    closed: [1],
    info: 'We serve seasonal Italian dishes, including gluten-free pasta and vegan options. Mains start at $18. We seat up to eight guests per table.',
    prompts: ['Reserve a table', 'What’s on the menu?'],
  },
  {
    id: 'realty',
    label: 'Real estate',
    name: 'Nova',
    role: 'Property assistant',
    business: 'Cedar Realty',
    item: 'viewing',
    hours: '10 AM to 6 PM, Monday through Saturday',
    address: '80 Maple Avenue, Portland',
    times: [10, 11, 13, 14, 15, 16, 17],
    closed: [0],
    info: 'Our featured listing is a two-bedroom loft at 80 Maple Avenue. It has a balcony and parking and rents for $2,100 a month. Viewings are free.',
    prompts: ['Schedule a viewing', 'Tell me about the loft'],
  },
  {
    id: 'clinic',
    label: 'Healthcare',
    name: 'Iris',
    role: 'Front desk assistant',
    business: 'Bloom Dental',
    item: 'dental visit',
    hours: '8 AM to 4 PM, Monday through Friday',
    address: '24 Pine Road, Portland',
    times: [8, 9, 10, 11, 13, 14, 15],
    closed: [0, 6],
    info: 'We schedule routine exams and cleanings for new and returning patients. Bring your ID and insurance card. Call the office directly for cost estimates or clinical questions.',
    prompts: ['Schedule a visit', 'What should I bring?'],
  },
]

export function greeting(s, contact = null) {
  if (!contact && s.id === 'reception' && !s.greeting)
    return `${s.business}, this is ${s.name}. How can I help you today?`
  const hi = contact ? 'Hi ' + contact.name.split(' ')[0] + '! ' : 'Hi! '
  return (
    s.greeting ||
    hi +
      `I’m ${s.name}, the AI assistant at ${s.business}. ${s.id === 'dining' ? 'Would you like to reserve a table or ask about our menu?' : 'How can I help you today?'}`
  )
}
