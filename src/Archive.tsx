import { useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  Download,
  History,
  Phone,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { Dialog } from './Dialogs'
import { api, calendar, dateText, saveFile, timer, type Archive, type Call } from './model'

function summary(c: Call) {
  const turns = c.messages.filter((m) => m.role === 'user').length
  const booking = c.messages.findLast((m) => m.role === 'agent' && m.text.startsWith('You’re booked'))
  return booking
    ? booking.text.split(' You can find')[0]
    : turns
      ? turns + ' caller message' + (turns === 1 ? '' : 's') + ' · No booking made'
      : 'No caller messages'
}
function report(c: Call) {
  const details = [
    c.agent.business,
    c.agent.label,
    dateText(c.started),
    timer((c.ended || Date.now()) - c.started),
    c.contact?.name || 'Guest',
    summary(c),
  ].join('\n')
  const transcript = c.messages
    .map(
      (m) =>
        timer(m.at - c.started) + '  ' + (m.role === 'user' ? 'You' : c.agent.name) + ' — ' + m.text,
    )
    .join('\n')
  saveFile('Voxline-' + c.id.slice(0, 8) + '.txt', details + '\n\n' + transcript)
}
export function Records({
  data,
  bookings,
  refresh,
  back,
  review,
  notify,
}: {
  data: Archive
  bookings: boolean
  refresh: () => void
  back: () => void
  review: (c: Call) => void
  notify: (s: string) => void
}) {
  const [term, setTerm] = useState('')
  const [view, show] = useState<Call | null>(null)
  const [confirm, ask] = useState('')
  const q = term.trim().toLowerCase()
  const calls = data.calls.filter((c) =>
    [c.agent.name, c.agent.business, c.agent.label, c.contact?.name, ...c.messages.map((m) => m.text)]
      .join(' ')
      .toLowerCase()
      .includes(q),
  )
  const list = data.bookings.filter((b) =>
    [b.name, b.agent.business, b.agent.label, b.label, b.agent.item].join(' ').toLowerCase().includes(q),
  )
  const empty = bookings ? !list.length : !calls.length
  async function remove() {
    try {
      await api((bookings ? 'bookings/' : 'calls/') + confirm, undefined, 'DELETE')
      ask('')
      show(null)
      refresh()
      notify(bookings ? 'Booking canceled' : 'Call deleted')
    } catch (e) {
      notify((e as Error).message)
    }
  }
  return (
    <>
      <div className="heading">
        <div>
          <h1>{bookings ? 'Bookings' : 'Call history'}</h1>
          <p>
            {bookings
              ? 'Manage confirmed times and add them to your calendar.'
              : 'Search conversations and download transcripts.'}
          </p>
        </div>
        <label className="search">
          <Search />
          <input
            aria-label="Search"
            placeholder={bookings ? 'Search bookings' : 'Search transcripts'}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
      </div>
      <section className="records">
        {empty ? (
          <div className="nothing">
            {bookings ? <CalendarDays /> : <History />}
            <h2>{q ? 'No results' : bookings ? 'No bookings yet' : 'No calls yet'}</h2>
            <p>
              {q
                ? 'Try a different search.'
                : bookings
                  ? 'Ask an agent to find an available time.'
                  : 'Start a call to save your first transcript.'}
            </p>
            <button className="primary" onClick={q ? () => setTerm('') : back}>
              {q ? 'Clear search' : 'Open playground'}
              <ArrowRight />
            </button>
          </div>
        ) : bookings ? (
          list.map((b) => (
            <article key={b.id}>
              <div className="stamp">
                <CalendarDays />
              </div>
              <div className="record-info">
                <b>{b.label}</b>
                <span>
                  {b.agent.business} · {b.agent.item}
                  {b.party ? ' for ' + b.party : ''} · {b.name}
                </span>
              </div>
              <button className="secondary" onClick={() => calendar(b)}>
                <CalendarPlus />
                Add to calendar
              </button>
              <button
                className="icon"
                title="Cancel booking"
                aria-label="Cancel booking"
                onClick={() => ask(b.id)}
              >
                <X />
              </button>
            </article>
          ))
        ) : (
          calls.map((c) => (
            <button className="record" key={c.id} onClick={() => show(c)}>
              <div className="stamp">
                <Phone />
              </div>
              <div className="record-info">
                <b>
                  {c.agent.name} · {c.agent.business}
                </b>
                <span>
                  {dateText(c.started)} · {c.contact?.name || 'Guest'}
                </span>
              </div>
              <span>{c.ended ? timer(c.ended - c.started) : 'In progress'}</span>
              <ChevronRight />
            </button>
          ))
        )}
      </section>
      {view && (
        <Dialog title={view.agent.name + ' · ' + view.agent.label} close={() => show(null)}>
          <p className="intro">
            {dateText(view.started)} ·{' '}
            {view.channel === 'phone'
              ? 'Phone'
              : view.channel === 'preview'
                ? 'Callback preview'
                : 'Browser'}
          </p>
          <div className="hint">{summary(view)}</div>
          <div className="past-lines">
            {view.messages.map((m, i) => (
              <div key={i}>
                <b>
                  {m.role === 'user' ? 'You' : view.agent.name}{' '}
                  <small>{timer(m.at - view.started)}</small>
                </b>
                <p>{m.text}</p>
              </div>
            ))}
          </div>
          <div className="actions">
            {view.ended ? (
              <button className="ghost danger" onClick={() => ask(view.id)}>
                <Trash2 />
                Delete call
              </button>
            ) : (
              <button className="ghost" onClick={() => review(view)}>
                Resume call
              </button>
            )}
            <button className="primary" onClick={() => report(view)}>
              <Download />
              Export report
            </button>
          </div>
        </Dialog>
      )}
      {confirm && (
        <Dialog title={bookings ? 'Cancel booking?' : 'Delete call?'} close={() => ask('')}>
          <p className="intro">
            {bookings
              ? 'This releases the slot. Remove any exported calendar event separately.'
              : 'This deletes the transcript and contact details. Any confirmed bookings will remain.'}
          </p>
          <div className="actions">
            <button className="ghost" onClick={() => ask('')}>
              Keep
            </button>
            <button className="primary destructive" onClick={remove}>
              {bookings ? 'Cancel booking' : 'Delete call'}
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
