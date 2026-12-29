import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleHelp,
  Info,
  PhoneOutgoing,
  ShieldCheck,
  X,
  RotateCcw,
  LoaderCircle,
  AudioLines,
  CalendarDays,
  History,
  Mic,
} from 'lucide-react'
import { api, type Agent, type Call, type Config } from './model'
import { scenarios } from './scenarios'
import { canListen } from './voice'
import { VoicePicker, type AudioSettings } from './VoicePicker'

export function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Settings({
  agent,
  save,
  close,
  audio,
}: {
  agent: Agent
  save: (agent: Agent) => void
  close: () => void
  audio: AudioSettings
}) {
  const [draft, set] = useState<Agent>({ ...agent, speed: Math.min(1.2, agent.speed || 1) })
  const defaults = scenarios.find((x) => x.id === agent.id)!
  const field = (
    key: 'business' | 'name' | 'greeting' | 'info' | 'address',
    title: string,
    max: number,
    rows = 0,
  ) => {
    const props = {
      value: draft[key] || '',
      maxLength: max,
      required: key !== 'greeting',
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        set({ ...draft, [key]: e.target.value }),
    }
    return (
      <label>
        {title}
        {rows ? (
          <textarea {...props} rows={rows} placeholder="Use the default greeting" />
        ) : (
          <input {...props} />
        )}
      </label>
    )
  }
  return (
    <Dialog title="Agent settings" close={close}>
      <p className="intro">Customize the {agent.label.toLowerCase()} scenario for your next call.</p>
      <VoicePicker draft={draft} set={set} audio={audio} />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save({
            ...draft,
            name: draft.name.trim() || defaults.name,
            business: draft.business.trim() || defaults.business,
            address: draft.address.trim() || defaults.address,
            info: draft.info.trim() || defaults.info,
          })
        }}
      >
        <div className="pair">
          {field('name', 'Agent name', 32)}
          {field('business', 'Business name', 64)}
        </div>
        <label>
          Speaking speed · {(draft.speed || 1).toFixed(2)}×
          <input
            type="range"
            min=".7"
            max="1.2"
            step=".05"
            value={draft.speed || 1}
            onChange={(e) => set({ ...draft, speed: +e.target.value })}
          />
        </label>
        {canListen && (
          <label className="check">
            <input
              type="checkbox"
              checked={draft.handsFree ?? true}
              onChange={(e) => set({ ...draft, handsFree: e.target.checked })}
            />{' '}
            Hands-free mode. Tap the mic once, then speak naturally to interrupt or reply. Your browser
            may process speech online.
          </label>
        )}
        {field('greeting', 'Opening message (optional)', 250, 2)}
        {field('info', 'Services and pricing', 600, 3)}
        {field('address', 'Address', 100)}
        <div className="actions">
          <button className="ghost" type="button" onClick={() => set(defaults)}>
            <RotateCcw />
            Reset defaults
          </button>
          <button className="primary">
            <Check />
            Save changes
          </button>
        </div>
      </form>
    </Dialog>
  )
}
export function Callback({
  agent,
  config,
  close,
  connected,
}: {
  agent: Agent
  config: Config
  close: () => void
  connected: (call: Call) => void
}) {
  const [details, set] = useState({
    name: '',
    email: '',
    phone: '',
    company: '',
    website: '',
    consent: false,
  })
  const [step, codeStep] = useState<{ id: string; preview: string | null } | null>(null)
  const [code, enter] = useState(''),
    [error, fail] = useState(''),
    [sending, wait] = useState(false)
  const live = config.live
  async function submit() {
    fail('')
    wait(true)
    try {
      if (step) connected(await api<Call>('verify', { id: step.id, code }))
      else
        codeStep(
          await api('code', {
            ...details,
            agent: {
              ...agent,
              business: details.company.trim() || agent.business,
              website: details.website,
            },
          }),
        )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const field = (
    key: 'name' | 'email' | 'phone' | 'company' | 'website',
    title: string,
    placeholder: string,
    type = 'text',
  ) => (
    <label>
      {title}
      <input
        type={type}
        value={details[key]}
        maxLength={key === 'company' ? 64 : 160}
        placeholder={placeholder}
        required={!['website', 'company'].includes(key)}
        onChange={(e) => set({ ...details, [key]: e.target.value })}
      />
    </label>
  )
  return (
    <Dialog
      close={() => {
        if (!sending) close()
      }}
      title={step ? 'Enter your code' : live ? 'Try by phone' : 'Callback preview'}
    >
      <p className="intro">
        {live
          ? step
            ? 'We sent a verification code to ' + details.phone + '.'
            : 'Request a one-time demo call from ' + agent.name + '.'
          : 'This preview runs in your browser. Use sample details. No phone call or text will be sent.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {step ? (
          <>
            {step.preview && (
              <div className="hint">
                <ShieldCheck /> Your local preview code is <strong>{step.preview}</strong>
              </div>
            )}
            <label>
              Six-digit code
              <input
                className="code"
                aria-label="Six-digit code"
                autoComplete="one-time-code"
                autoFocus
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                value={code}
                onChange={(e) => enter(e.target.value.replace(/\D/g, ''))}
              />
            </label>
            <small>Valid for five minutes. Go back to request a new code.</small>
          </>
        ) : (
          <>
            {field('phone', 'Phone number', '+1 202 555 0104', 'tel')}
            {field('name', 'Name', 'Alex Lee')}
            {field('email', 'Email', 'alex@example.com', 'email')}
            <details>
              <summary>Business details (optional)</summary>
              {field('company', 'Business name', agent.business)}
              {field('website', 'Website', 'https://example.com')}
              <small>The agent can share this address. Website content isn’t fetched.</small>
            </details>
            {live && (
              <label className="check">
                <input
                  type="checkbox"
                  required
                  checked={details.consent}
                  onChange={(e) => set({ ...details, consent: e.target.checked })}
                />{' '}
                I agree to one verification SMS and a demo call on my own number.
              </label>
            )}
            <div className="hint">
              <Info />
              <span>
                Call details and transcripts are saved locally. You can delete them in Call history.
              </span>
            </div>
          </>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="actions">
          {step && (
            <button
              className="ghost"
              type="button"
              disabled={sending}
              onClick={() => {
                codeStep(null)
                fail('')
                enter('')
              }}
            >
              <ArrowLeft />
              Back
            </button>
          )}
          <button className="primary" disabled={sending || (!!step && code.length !== 6)}>
            {sending ? <LoaderCircle className="spin" /> : step ? <PhoneOutgoing /> : <ArrowRight />}
            {step ? (live ? 'Call me' : 'Start preview') : live ? 'Send code' : 'Get preview code'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
export function Help({ config, close }: { config: Config; close: () => void }) {
  return (
    <Dialog title="How it works" close={close}>
      <div className="tips">
        <p>
          <AudioLines />
          <span>
            <b>Choose a scenario</b>Each agent represents a fictional business. Change the voice,
            greeting or business details in Agent settings.
          </span>
        </p>
        <p>
          <Mic />
          <span>
            <b>Start a conversation</b>The local voice runs on this Mac. Tap the mic for each turn or to
            interrupt, or type a message. Your browser may process speech online. Only the optional
            ElevenLabs voice sends replies there.
          </span>
        </p>
        <p>
          <CalendarDays />
          <span>
            <b>Confirm a time</b>Ask to book, choose a time, then confirm. Demo slots use {config.zone}{' '}
            time. Manage them in Bookings or export to your calendar.
          </span>
        </p>
        <p>
          <History />
          <span>
            <b>Review your call</b>Transcripts stay on this computer. Search, export or delete them in
            Call history. Use sample data only.
          </span>
        </p>
        <p>
          <CircleHelp />
          <span>
            <b>{config.ai ? 'AI answers enabled' : 'Local demo mode'}</b>
            {config.ai
              ? 'When the local rules can’t answer, recent messages and the business profile are sent to OpenAI.'
              : 'The local assistant uses rules for bookings and common questions. It doesn’t need an AI key.'}{' '}
            {config.live
              ? 'Phone mode uses Twilio for SMS verification and calls.'
              : 'Try by phone opens a local callback preview.'}
          </span>
        </p>
      </div>
    </Dialog>
  )
}
