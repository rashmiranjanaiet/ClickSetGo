import { playSpeech } from './audio'
import { closeAudio, unlockAudio } from './pcm'
import { microphone } from './vad'
import { useEffect, useRef, useState } from 'react'
import type { Agent } from './model'

type SpeechInput = {
  lang: string
  interimResults: boolean
  continuous: boolean
  start(track?: MediaStreamTrack): void
  abort(): void
  onerror: (e: { error: string }) => void
  onend: () => void
  onresult: (e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void
}
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechInput
  webkitSpeechRecognition?: new () => SpeechInput
}
const Rec =
  (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition
export const canListen = !!Rec
type MicSession = {
  task: AbortController
  track?: MediaStreamTrack
  rec?: SpeechInput
  repeat: boolean
  waiting: boolean
  timer?: number
}
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function useVoice(submit: (text: string) => void, warn: (s: string) => void, handsFree: boolean) {
  const [sound, setSound] = useState(true),
    [speaking, setSpeaking] = useState(false)
  const [listening, setListening] = useState(false),
    [interim, setInterim] = useState('')
  const mic = useRef<MicSession | null>(null),
    controller = useRef<AbortController | null>(null)
  const enabled = useRef(true)
  const [loading, setLoading] = useState(false),
    [error, setError] = useState('')
  const current = useRef(submit)
  const lastOutput = useRef({ text: '', until: 0 })
  current.current = submit

  function quiet() {
    controller.current?.abort()
    controller.current = null
    lastOutput.current.until = performance.now() + 400
    setLoading(false)
    setError('')
    setSpeaking(false)
  }
  function mute() {
    const session = mic.current
    mic.current = null
    clearTimeout(session?.timer)
    session?.task.abort()
    session?.rec?.abort()
    setListening(false)
    setInterim('')
  }
  function recognize(session: MicSession) {
    if (!Rec || mic.current !== session || session.waiting || session.rec) return
    clearTimeout(session.timer)
    const rec = (session.rec = new Rec())
    rec.interimResults = true
    rec.continuous = false
    rec.lang = 'en-US'
    const active = () => mic.current === session && session.rec === rec
    rec.onresult = (e) => {
      if (!active()) return
      const result = e.results[e.results.length - 1]
      const text = result[0].transcript.trim()
      if (!text) return
      const output = lastOutput.current
      if (
        performance.now() < output.until &&
        output.text.includes(words(text)) &&
        (!result.isFinal || text.split(/\s+/).length > 3)
      )
        return
      if (controller.current) quiet()
      if (!result.isFinal) {
        setInterim(text)
        return
      }
      session.rec = undefined
      rec.abort()
      setInterim('')
      if (session.repeat) session.waiting = true
      else mute()
      current.current(text)
    }
    rec.onerror = (e) => {
      if (!active()) return
      if (e.error === 'no-speech' && session.repeat) return
      mute()
      if (e.error === 'aborted') return
      warn(
        e.error === 'not-allowed'
          ? 'Microphone blocked. Allow access in your browser, or type below.'
          : e.error === 'no-speech'
            ? 'I didn’t hear anything. Tap the mic to try again.'
            : 'Voice input unavailable. Type below or try the mic again.',
      )
    }
    rec.onend = () => {
      if (!active()) return
      session.rec = undefined
      setInterim('')
      if (session.repeat) session.timer = window.setTimeout(() => recognize(session), 130)
      else mute()
    }
    try {
      if (session.track) rec.start(session.track)
      else rec.start()
    } catch {
      mute()
      warn('Unable to start voice recognition. Type below.')
    }
  }
  function resume() {
    const session = mic.current
    if (session?.repeat && session.track) {
      session.waiting = false
      recognize(session)
    }
  }
  async function listen() {
    if (!Rec) return warn('Voice input isn’t available here. Try Chrome or type a message.')
    quiet()
    mute()
    const session: MicSession = { task: new AbortController(), repeat: handsFree, waiting: false }
    mic.current = session
    setListening(true)
    try {
      if (navigator.mediaDevices) {
        session.track = await microphone(
          session.task.signal,
          () => !!controller.current,
          () => {
            if (mic.current === session && controller.current) quiet()
          },
        )
        session.track.onended = () => {
          if (mic.current === session) mute()
        }
      } else session.repeat = false
      recognize(session)
    } catch {
      if (mic.current !== session) return
      mute()
      warn('Microphone unavailable. Allow access or type a message.')
    }
  }
  async function speak(text: string, agent: Agent, cue = '') {
    quiet()
    if (!mic.current?.repeat) mute()
    resume()
    if (!enabled.current) return
    const task = new AbortController()
    controller.current = task
    setLoading(true)
    try {
      await playSpeech(
        text,
        agent,
        task.signal,
        () => {
          if (task.signal.aborted) return
          lastOutput.current = { text: words(text), until: Infinity }
          setLoading(false)
          setSpeaking(true)
        },
        cue,
      )
    } catch (e) {
      if (task.signal.aborted) return
      const message = (e as Error).message
      const description = /ElevenLabs|local speech/i.test(message)
        ? message
        : 'Could not play audio. Check your speaker and browser permissions.'
      setError(description)
      warn(description)
    } finally {
      task.abort()
      if (controller.current === task) {
        controller.current = null
        lastOutput.current.until = performance.now() + 400
        setSpeaking(false)
        setLoading(false)
      }
    }
  }
  function toggleSound() {
    enabled.current = !enabled.current
    setSound(enabled.current)
    quiet()
  }
  function stop() {
    mute()
    quiet()
  }
  useEffect(() => {
    function release() {
      stop()
      closeAudio()
    }
    window.addEventListener('pagehide', release)
    return () => {
      window.removeEventListener('pagehide', release)
      release()
    }
  }, [])
  return {
    sound,
    speaking,
    loading,
    error,
    listening,
    interim,
    listen,
    mute,
    speak,
    toggleSound,
    stop,
    quiet,
    resume,
    unlock: unlockAudio,
  }
}
