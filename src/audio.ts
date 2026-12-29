import { playPCM } from './pcm'
import type { Agent } from './model'

// Feed MP3 frames to the player as they arrive. Browsers without MP3
// MediaSource support can still play the completed response.
async function source(response: Response, player: HTMLAudioElement, signal: AbortSignal) {
  if (!response.body || !window.MediaSource?.isTypeSupported('audio/mpeg')) {
    const blob = await response.blob()
    signal.throwIfAborted()
    player.src = URL.createObjectURL(blob)
    await player.play()
    return
  }
  const media = new MediaSource()
  const opened = event(media, 'sourceopen', signal)
  player.src = URL.createObjectURL(media)
  const started = player.play()
  await Promise.all([
    started,
    (async () => {
      await opened
      const buffer = media.addSourceBuffer('audio/mpeg')
      const reader = response.body!.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          signal.throwIfAborted()
          if (done) break
          buffer.appendBuffer(value.slice())
          await event(buffer, 'updateend', signal)
        }
        if (media.readyState === 'open') media.endOfStream()
      } finally {
        reader.releaseLock()
      }
    })(),
  ])
}

function event(target: EventTarget, name: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    function cleanup() {
      signal.removeEventListener('abort', failed)
      target.removeEventListener(name, ok)
      target.removeEventListener('error', failed)
    }
    function ok() {
      cleanup()
      resolve()
    }
    function failed() {
      cleanup()
      reject(new Error('Audio stopped.'))
    }
    target.addEventListener(name, ok)
    target.addEventListener('error', failed)
    signal.addEventListener('abort', failed)
  })
}

export async function playSpeech(
  text: string,
  agent: Agent,
  signal: AbortSignal,
  playing: () => void,
  cue = '',
) {
  const response = await fetch('/api/speech', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      cue,
      agent: {
        id: agent.id,
        voiceId: agent.voiceId,
        speed: agent.speed,
        provider: agent.provider,
        localVoice: agent.localVoice,
      },
    }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error || 'Speech is unavailable.')
  }
  signal.throwIfAborted()
  if (response.headers.get('content-type')?.startsWith('audio/pcm'))
    return playPCM(response, signal, playing)
  const player = new Audio()
  player.onplaying = playing
  try {
    await Promise.all([event(player, 'ended', signal), source(response, player, signal)])
  } finally {
    player.onplaying = null
    player.pause()
    if (player.src) URL.revokeObjectURL(player.src)
    player.removeAttribute('src')
    player.load()
  }
}
