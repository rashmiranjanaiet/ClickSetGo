import { useEffect, useState } from 'react'
import { AudioLines, ExternalLink, Square, Volume2 } from 'lucide-react'
import { api, type Agent, type VoiceList } from './model'

export type AudioSettings = {
  connected: boolean
  update: (connected: boolean) => void
  preview: (a: Agent) => void
  stop: () => void
  playing: boolean
  error: string
}
function CloudPicker({
  draft,
  set,
  audio,
}: {
  draft: Agent
  set: (a: Agent) => void
  audio: AudioSettings
}) {
  const [list, show] = useState<VoiceList | null>(null)
  const [busy, wait] = useState(audio.connected)
  const [error, fail] = useState('')
  const [secret, enter] = useState('')
  useEffect(() => {
    if (!audio.connected) return
    let ready = true
    api<VoiceList>('voices')
      .then((result) => {
        if (ready) show(result)
      })
      .catch((e) => {
        if (ready) fail(e.message)
      })
      .finally(() => {
        if (ready) wait(false)
      })
    return () => {
      ready = false
    }
  }, [])
  async function connect(disconnect = false) {
    if (busy || (!disconnect && !secret.trim())) return
    audio.stop()
    wait(true)
    fail('')
    try {
      const result = await api<VoiceList>(
        'voices',
        disconnect ? undefined : { key: secret },
        disconnect ? 'DELETE' : 'POST',
      )
      enter('')
      show(result)
      audio.update(result.connected)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const choices = list?.voices || []
  const automatic =
    choices.find((v) => v.id === list?.preferred) ||
    choices.find((v) => v.gender === (draft.id === 'dining' ? 'male' : 'female')) ||
    choices[0]
  const selected = choices.find((v) => v.id === draft.voiceId) || automatic
  return (
    <section className="eleven">
      <div className="voice-title">
        <strong>
          <AudioLines /> ElevenLabs voice
        </strong>
        {list?.connected ? (
          <button className="text-link" type="button" disabled={busy} onClick={() => connect(true)}>
            Disconnect
          </button>
        ) : (
          <a href="https://elevenlabs.io/app/developers/api-keys" target="_blank" rel="noreferrer">
            Get API key <ExternalLink />
          </a>
        )}
      </div>
      {selected ? (
        <>
          <div className="voice-picker">
            <select
              aria-label="ElevenLabs voice"
              value={selected.id}
              onChange={(e) => {
                audio.stop()
                set({ ...draft, voiceId: e.target.value })
              }}
            >
              {choices.map((v) => (
                <option value={v.id} key={v.id}>
                  {v.name}
                  {v.accent ? ' · ' + v.accent : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                audio.playing ? audio.stop() : audio.preview({ ...draft, voiceId: selected.id })
              }
            >
              {audio.playing ? (
                <>
                  <Square />
                  Stop
                </>
              ) : (
                <>
                  <Volume2 />
                  Preview
                </>
              )}
            </button>
          </div>
          <small>Previews and spoken replies use your ElevenLabs credits.</small>
        </>
      ) : busy ? (
        <small>Loading your voices…</small>
      ) : (
        <>
          <div className="voice-picker">
            <input
              type="password"
              autoComplete="off"
              aria-label="ElevenLabs API key"
              placeholder="ElevenLabs API key"
              value={secret}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  connect()
                }
              }}
              onChange={(e) => enter(e.target.value)}
            />
            <button
              type="button"
              disabled={!secret.trim()}
              className="primary"
              onClick={() => connect()}
            >
              Connect
            </button>
          </div>
          <small>
            Enable Voices read and Text to Speech. Your key stays in server memory until you disconnect
            or restart. Spoken replies go to ElevenLabs.
          </small>
        </>
      )}
      {(error || audio.error) && (
        <div className="error" role="alert">
          {error || audio.error}
        </div>
      )}
    </section>
  )
}

type PickerProps = { draft: Agent; set: (a: Agent) => void; audio: AudioSettings }

export function VoicePicker({ draft, set, audio }: PickerProps) {
  const local = draft.provider !== 'elevenlabs'
  return (
    <>
      <label className="provider">
        Speech engine
        <select
          value={local ? 'local' : 'elevenlabs'}
          onChange={(e) => {
            audio.stop()
            set({ ...draft, provider: e.target.value === 'local' ? 'local' : 'elevenlabs' })
          }}
        >
          <option value="local">Local · Qwen3-TTS</option>
          <option value="elevenlabs">ElevenLabs</option>
        </select>
      </label>
      {local ? (
        <section className="eleven">
          <div className="voice-title">
            <strong>
              <AudioLines /> Local voice
            </strong>
            <small>Apple Metal</small>
          </div>
          <div className="voice-picker">
            <select
              aria-label="Local voice"
              value={draft.localVoice || ''}
              onChange={(e) => {
                audio.stop()
                set({ ...draft, localVoice: e.target.value })
              }}
            >
              <option value="">Automatic · {draft.name}</option>
              {[
                'Serena',
                'Vivian',
                'Ryan',
                'Aiden',
                'Sohee',
                'Ono_Anna',
                'Uncle_Fu',
                'Eric',
                'Dylan',
              ].map((v) => (
                <option key={v} value={v.toLowerCase()}>
                  {v.replace('_', ' ')}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="secondary"
              onClick={() => (audio.playing ? audio.stop() : audio.preview(draft))}
            >
              {audio.playing ? (
                <>
                  <Square />
                  Stop
                </>
              ) : (
                <>
                  <Volume2 />
                  Preview
                </>
              )}
            </button>
          </div>
          <small>Synthesized on this Mac. No voice API key needed.</small>
          {audio.error && (
            <div className="error" role="alert">
              {audio.error}
            </div>
          )}
        </section>
      ) : (
        <CloudPicker draft={draft} set={set} audio={audio} />
      )}
    </>
  )
}
