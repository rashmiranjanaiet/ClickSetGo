import { scenarios } from './scenarios'
export type Agent = (typeof scenarios)[number] & {
  greeting?: string
  website?: string
  provider?: 'local' | 'elevenlabs'
  localVoice?: string
  voiceId?: string
  speed?: number
  handsFree?: boolean
}
export type Call = {
  id: string
  agent: Agent
  channel: 'browser' | 'preview' | 'phone'
  started: number
  ended: number | null
  messages: { role: 'user' | 'agent'; text: string; at: number }[]
  options: string[]
  contact?: { name: string; email: string; phone: string }
  reason?: string
}
export type Booking = {
  id: string
  callId: string
  agent: Agent
  slot: number
  label: string
  party?: number
  name: string
}
export type Archive = { calls: Call[]; bookings: Booking[] }
export type VoiceList = {
  connected: boolean
  preferred: string
  voices: { id: string; name: string; accent: string; gender: string; conversational: boolean }[]
}
export type Config = { elevenLabs: boolean; live: boolean; ai: boolean; zone: string }
export async function api<T>(path: string, data?: unknown, method = data ? 'POST' : 'GET'): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
  })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error || 'Request failed')
  return value
}
export function timer(ms: number) {
  const s = Math.max(Math.floor(ms / 1000), 0)
  return [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
export const dateText = (time: number) =>
  new Date(time).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
export function saveFile(name: string, text: string, type = 'text/plain') {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
export function calendar(entry: Booking) {
  const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
  const escape = (s: string) => s.replace(/([\\,;])/g, '\\$1').replace(/\r?\n/g, '\\n')
  saveFile(
    'voxline-' + entry.id.slice(0, 8) + '.ics',
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Voxline//Playground//EN',
      'BEGIN:VEVENT',
      'UID:' + entry.id + '@voxline.local',
      'DTSTAMP:' + stamp(Date.now()),
      'DTSTART:' + stamp(entry.slot),
      'DTEND:' + stamp(entry.slot + 1800000),
      'SUMMARY:' + escape(entry.agent.business + ' — ' + entry.agent.item),
      'LOCATION:' + escape(entry.agent.address),
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\r\n'),
    'text/calendar',
  )
}
