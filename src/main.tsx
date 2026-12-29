import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  CalendarDays,
  Check,
  CircleHelp,
  Clock3,
  Headset,
  History,
  House,
  LoaderCircle,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  SendHorizontal,
  SlidersHorizontal,
  Stethoscope,
  Utensils,
  Volume2,
  VolumeX,
  X,
  ArrowUpRight,
  MessageSquareText,
  Sparkles,
} from 'lucide-react'
import { api, timer, type Call, type Agent, type Config, type Archive } from './model'
import { greeting, scenarios } from './scenarios'
import { canListen, useVoice } from './voice'
import { Callback, Settings, Help } from './Dialogs'
import { Records } from './Archive'
import Orb from './Orb'
import './styles.css'

const tabs = [
  { title: 'Playground', Icon: AudioLines },
  { title: 'Call history', Icon: History },
  { title: 'Bookings', Icon: CalendarDays },
]
const icons = [Headset, Utensils, House, Stethoscope]
const key = 'voxline.profiles.v1'
function loadProfiles(): Agent[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]')
    return scenarios.map((s) => ({ ...s, ...saved.find((a: Agent) => s.id === a.id) }))
  } catch {
    return scenarios
  }
}
function Clock({ call }: { call: Call | null }) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!call || call.ended) return
    const id = setInterval(() => tick((t) => t + 1), 500)
    return () => clearInterval(id)
  }, [call])
  return (
    <span className="clock">
      <Clock3 />
      {timer(call ? (call.ended || Date.now()) - call.started : 0)}
    </span>
  )
}
function App() {
  const [tab, setTab] = useState(0)
  const [profiles, setProfiles] = useState(loadProfiles)
  const [selected, select] = useState(0)
  const [modal, open] = useState<'help' | 'settings' | 'callback' | null>(null)
  const [call, setCall] = useState<Call | null>(null)
  const [message, type] = useState(''),
    [pending, processing] = useState(false)
  const [notice, toast] = useState('')
  const [config, configure] = useState<Config | null>(null)
  const [archive, setArchive] = useState<Archive>({ calls: [], bookings: [] })
  const scroll = useRef<HTMLDivElement>(null)
  const live = !!call && !call.ended,
    phone = call?.channel === 'phone' && live
  const voice = useVoice((text) => send(text, true), toast, profiles[selected].handsFree ?? true)
  const agent: Agent = call
    ? { ...call.agent, voiceId: profiles[selected].voiceId, speed: profiles[selected].speed }
    : profiles[selected]
  const status = call?.ended
    ? 'Call ended'
    : phone
      ? 'Phone call'
      : pending
        ? live
          ? 'Working…'
          : 'Connecting'
        : voice.loading
          ? 'Preparing voice…'
          : voice.speaking
            ? 'Speaking'
            : voice.listening
              ? 'Listening'
              : live
                ? 'Connected'
                : 'Ready'
  useEffect(() => {
    document.title = tabs[tab].title + ' · Voxline'
    if (tab) refresh()
  }, [tab])
  useEffect(() => {
    api<Config>('config')
      .then((c) => {
        configure(c)
        if (window.location.hash === '#voice') {
          open('settings')
          window.history.replaceState(null, '', window.location.pathname)
        }
      })
      .catch(() => toast('Cannot reach the server. Restart Voxline and reload.'))
    const id = sessionStorage.getItem('voxline.active')
    if (id)
      api<Call>('calls/' + id)
        .then((c) => {
          if (!c.ended) connect(c, false)
        })
        .catch(() => sessionStorage.removeItem('voxline.active'))
  }, [])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => toast(''), 5200)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    if (!scroll.current) return
    scroll.current.scrollTop = scroll.current.scrollHeight
  }, [call, pending, tab, voice.interim])
  useEffect(() => {
    if (!phone || !call) return
    let valid = true
    const t = setInterval(
      () =>
        api<Call>('calls/' + call.id)
          .then((c) => {
            if (valid) record(c)
          })
          .catch(() => toast('Couldn’t update the phone monitor. Retrying…')),
      1600,
    )
    return () => {
      valid = false
      clearInterval(t)
    }
  }, [phone, call?.id])
  function record(c: Call) {
    if (!c.ended) sessionStorage.setItem('voxline.active', c.id)
    else sessionStorage.removeItem('voxline.active')
    setCall(c)
  }
  async function refresh() {
    try {
      setArchive(await api<Archive>('history'))
    } catch (e) {
      toast((e as Error).message)
    }
  }
  function connect(c: Call, speak = true) {
    open(null)
    select(profiles.findIndex((x) => x.id === c.agent.id))
    record(c)
    type('')
    setTab(0)
    if (speak && c.channel !== 'phone')
      voice.speak(
        c.messages[0].text,
        profiles.find((a) => a.id === c.agent.id)!,
      )
  }
  async function send(value?: string, spoken = false) {
    if (pending || phone) return
    const text = value?.trim()
    if (value !== undefined && !text) return
    if (voice.sound) voice.unlock()
    if (spoken) voice.quiet()
    else voice.stop()
    processing(true)
    if (text) type('')
    try {
      let current = live ? call! : await api<Call>('calls', { agent: profiles[selected] })
      record(current)
      if (text) {
        current = await api<Call>('calls/' + current.id + '/turn', { text })
        record(current)
      }
      if (current.ended) voice.mute()
      voice.speak(current.messages.at(-1)!.text, profiles[selected], text || '')
    } catch (e) {
      voice.resume()
      if (text) type(text)
      toast((e as Error).message)
    } finally {
      processing(false)
    }
  }
  async function end() {
    if (!call || pending) return
    voice.stop()
    processing(true)
    try {
      record(await api<Call>('calls/' + call.id + '/end', {}))
      type('')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      processing(false)
    }
  }
  function changePage(i: number) {
    if (tab === i) return
    if (i && (live || pending)) {
      toast('End your call before leaving the playground.')
      return
    }
    voice.stop()
    if (i) setCall(null)
    setTab(i)
  }
  function reset(i = selected) {
    if (live || pending) return
    voice.stop()
    select(i)
    setCall(null)
    type('')
  }
  function close() {
    if (modal === 'settings') voice.stop()
    open(null)
  }
  return (
    <>
      <header className="topbar">
        <div className="shell nav">
          <button className="brand" onClick={() => changePage(0)}>
            <img src="/mark.svg" alt="" />
            Voxline
          </button>
          <nav>
            {tabs.map(({ title, Icon }, i) => (
              <button
                key={title}
                aria-current={tab === i ? 'page' : undefined}
                onClick={() => changePage(i)}
              >
                <Icon />
                {title}
              </button>
            ))}
          </nav>
          <div className="tools">
            <button
              className="icon help"
              title="How it works"
              aria-label="How it works"
              onClick={() => {
                voice.stop()
                open('help')
              }}
            >
              <CircleHelp />
            </button>
            <button
              className="secondary phone-demo"
              disabled={live || pending || !config}
              onClick={() => {
                voice.stop()
                open('callback')
              }}
            >
              <PhoneCall />
              Try by phone
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        {tab !== 0 ? (
          <Records
            key={tab}
            data={archive}
            bookings={tab === 2}
            refresh={refresh}
            back={() => setTab(0)}
            review={(c) => connect(c, false)}
            notify={toast}
          />
        ) : (
          <>
            <div className="heading">
              <div>
                <h1>Voice playground</h1>
                <p>Choose a scenario and talk to a voice agent.</p>
              </div>
              <button
                className="secondary settings"
                disabled={live || pending}
                onClick={() => {
                  reset()
                  open('settings')
                }}
                aria-label="Agent settings"
              >
                <SlidersHorizontal />
                <span>Agent settings</span>
              </button>
            </div>
            <div className="scenarios" aria-label="Scenario">
              {profiles.map((s, i) => {
                const Icon = icons[i]
                return (
                  <button
                    key={s.id}
                    className={'scenario s' + i}
                    aria-pressed={selected === i}
                    disabled={live || pending}
                    onClick={() => reset(i)}
                  >
                    <span className="scenario-icon">
                      <Icon />
                    </span>
                    {s.label}
                    <span className="radio">{selected === i && <Check />}</span>
                  </button>
                )
              })}
            </div>
            <div className="console">
              <section className="agent">
                <div className="toolbar">
                  <span className={'status' + (call?.ended ? ' done' : '')} role="status">
                    <i />
                    {status}
                  </span>
                  {!phone && (
                    <button
                      className="icon sound"
                      title={voice.sound ? 'Mute agent' : 'Unmute agent'}
                      aria-label={voice.sound ? 'Mute agent' : 'Unmute agent'}
                      onClick={voice.toggleSound}
                    >
                      {voice.sound ? <Volume2 /> : <VolumeX />}
                    </button>
                  )}
                </div>
                <div className="art">
                  <Orb speaking={voice.speaking || voice.listening} />
                </div>
                <div className="identity">
                  <h2>{agent.name}</h2>
                  <p>
                    {agent.role}
                    <i />
                    {agent.business}
                  </p>
                </div>
                <div className="controls">
                  {live ? (
                    <>
                      {!phone && (
                        <button
                          className={'secondary listen' + (voice.listening ? ' active' : '')}
                          disabled={pending}
                          aria-label={voice.listening ? 'Stop microphone' : 'Speak'}
                          title={voice.listening ? 'Stop microphone' : 'Speak or interrupt'}
                          onClick={voice.listening ? voice.mute : voice.listen}
                        >
                          {voice.listening ? <MicOff /> : <Mic />}
                        </button>
                      )}
                      <button className="primary hangup" disabled={pending} onClick={end}>
                        <PhoneOff />
                        End call
                      </button>
                    </>
                  ) : (
                    <button
                      className="primary call"
                      disabled={pending || !config}
                      onClick={() => {
                        if (call) reset()
                        if (
                          profiles[selected].provider === 'elevenlabs' &&
                          !config?.elevenLabs &&
                          voice.sound
                        )
                          open('settings')
                        else send()
                      }}
                    >
                      {pending ? (
                        <LoaderCircle className="spin" />
                      ) : call ? (
                        <RotateCcw />
                      ) : (
                        <Phone fill="currentColor" />
                      )}
                      {call ? 'New call' : 'Start call'}
                    </button>
                  )}
                </div>
              </section>
              <section className="transcript">
                <header>
                  <h2>
                    <MessageSquareText />
                    Live transcript
                  </h2>
                  <Clock call={call} />
                </header>
                {call ? (
                  <div className="messages" ref={scroll} aria-live="polite">
                    {call.messages.map((m, i) => (
                      <div key={i} className={'line ' + m.role}>
                        <div className="speaker">
                          {m.role === 'user' ? 'You' : agent.name}
                          <span>{timer(m.at - call.started)}</span>
                        </div>
                        <div className="bubble">{m.text}</div>
                      </div>
                    ))}
                    {pending && <div className="thinking">One moment…</div>}
                    {voice.interim && <div className="thinking">{voice.interim}</div>}
                  </div>
                ) : (
                  <div className="empty">
                    <div className="empty-art">
                      <AudioLines strokeWidth={1.6} />
                    </div>
                    <h3>Ready when you are</h3>
                    <p>
                      Start a call or type a message to see
                      <br />
                      your conversation here.
                    </p>
                  </div>
                )}
                {call?.ended ? (
                  <div className="finished">
                    <span>{call.reason || 'Call saved'}</span>
                    <button className="secondary" onClick={() => changePage(1)}>
                      Call history <ArrowUpRight />
                    </button>
                  </div>
                ) : phone ? (
                  <div className="finished">Follow the conversation here as you speak on the phone.</div>
                ) : (
                  <div className="composer">
                    <div className="prompt-label">
                      <Sparkles /> {live ? 'Quick replies' : 'Try asking'}
                    </div>
                    <div className="prompts">
                      {(call?.options || agent.prompts).map((p) => (
                        <button key={p} disabled={pending} onClick={() => send(p)}>
                          {p}
                          <ArrowUpRight />
                        </button>
                      ))}
                    </div>
                    <form
                      className="input"
                      onSubmit={(e) => {
                        e.preventDefault()
                        send(message)
                      }}
                    >
                      <input
                        type="text"
                        maxLength={700}
                        aria-label="Message"
                        placeholder={voice.listening ? 'Listening…' : 'Type a message…'}
                        value={message}
                        onChange={(e) => type(e.target.value)}
                      />
                      {!live && canListen && (
                        <button
                          type="button"
                          className={'icon mic' + (voice.listening ? ' active' : '')}
                          aria-label={voice.listening ? 'Stop microphone' : 'Speak'}
                          title="Voice input"
                          onClick={voice.listening ? voice.mute : voice.listen}
                        >
                          {voice.listening ? <MicOff /> : <Mic />}
                        </button>
                      )}
                      <button
                        className="send icon"
                        aria-label="Send message"
                        disabled={pending || !message.trim()}
                      >
                        <SendHorizontal />
                      </button>
                    </form>
                  </div>
                )}
              </section>
            </div>
            <div className="footnote">
              {profiles[selected].provider === 'elevenlabs' && config && !config.elevenLabs && !phone ? (
                <>
                  <button
                    className="text-link"
                    onClick={() => {
                      voice.stop()
                      open('settings')
                    }}
                  >
                    Connect ElevenLabs
                  </button>
                  <span>for spoken replies, or type to chat.</span>
                </>
              ) : (
                <>
                  <Mic />
                  {live && !phone
                    ? (profiles[selected].handsFree ?? true)
                      ? voice.listening
                        ? 'Speak to interrupt, or tap the mic to pause.'
                        : 'Tap the mic for hands-free conversation.'
                      : 'Tap the mic for each turn, or type a message.'
                    : phone
                      ? 'Phone call in progress'
                      : !canListen
                        ? 'Type a message to chat in this browser.'
                        : 'Microphone access is optional. You can also type to chat.'}
                </>
              )}
            </div>
          </>
        )}
      </main>
      {modal === 'settings' && (
        <Settings
          agent={profiles[selected]}
          close={close}
          audio={{
            connected: !!config?.elevenLabs,
            update: (elevenLabs) => configure((c) => (c ? { ...c, elevenLabs } : c)),
            error: voice.error,
            playing: voice.speaking || voice.loading,
            stop: voice.stop,
            preview: (a) => {
              if (!voice.sound) voice.toggleSound()
              voice.unlock()
              voice.speak(greeting(a), a)
            },
          }}
          save={(a) => {
            const next = profiles.map((p, i) => (i === selected ? a : p))
            localStorage.setItem(key, JSON.stringify(next))
            setProfiles(next)
            close()
            toast('Agent settings saved')
          }}
        />
      )}
      {modal === 'callback' && config && (
        <Callback agent={profiles[selected]} config={config} close={close} connected={connect} />
      )}
      {modal === 'help' && (
        <Help
          config={config || { live: false, ai: false, elevenLabs: false, zone: 'local' }}
          close={close}
        />
      )}
      {notice && (
        <div role="status" className="toast">
          {notice}
          <button className="icon" aria-label="Dismiss" onClick={() => toast('')}>
            <X />
          </button>
        </div>
      )}
    </>
  )
}
createRoot(document.querySelector('#root')!).render(<App />)
