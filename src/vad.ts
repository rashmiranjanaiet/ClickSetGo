import { unlockAudio } from './pcm'

// Estimate the noise floor during quiet frames. Require sustained speech-band
// energy so single clicks and quiet room noise don't cut off a reply.
export class VoiceActivity {
  private noise = 0.003
  private evidence = 0
  private previous = 0
  private active = false
  update(rms: number, band: number, ms: number, playing: boolean) {
    const elapsed = Math.min(25, Math.max(0, ms - this.previous))
    this.previous = ms
    const threshold = Math.max(playing ? 0.018 : 0.012, this.noise * (playing ? 4 : 2.8))
    const voice = rms > threshold && band > 0.48
    if (!voice) {
      if (!playing) this.noise += 0.03 * (Math.min(0.02, rms) - this.noise)
      this.evidence = Math.max(0, this.evidence - elapsed * 1.5)
      if (!this.evidence) this.active = false
      return false
    }
    this.evidence = Math.min(120, this.evidence + elapsed)
    if (!this.active && this.evidence >= (playing ? 80 : 60)) {
      this.active = true
      return true
    }
    return false
  }
}

export async function microphone(signal: AbortSignal, playing: () => boolean, interrupt: () => void) {
  const ctx = unlockAudio()
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  })
  const track = stream.getAudioTracks()[0]
  if (signal.aborted) {
    track.stop()
    signal.throwIfAborted()
  }
  const input = ctx.createMediaStreamSource(stream)
  const meter = ctx.createAnalyser()
  meter.fftSize = 1024
  meter.smoothingTimeConstant = 0.15
  input.connect(meter)
  const samples = new Float32Array(meter.fftSize)
  const spectrum = new Float32Array(meter.frequencyBinCount)
  const detector = new VoiceActivity()
  const timer = window.setInterval(() => {
    meter.getFloatTimeDomainData(samples)
    meter.getFloatFrequencyData(spectrum)
    let sum = 0,
      speech = 0,
      power = 0
    for (const x of samples) sum += x * x
    for (let i = 1; i < spectrum.length; i++) {
      const f = (i * ctx.sampleRate) / meter.fftSize
      const p = 10 ** (spectrum[i] / 10)
      if (f > 100 && f < 4000) speech += p
      power += p
    }
    if (
      detector.update(
        Math.sqrt(sum / samples.length),
        speech / (power + 1e-10),
        performance.now(),
        playing(),
      )
    )
      interrupt()
  }, 20)
  signal.addEventListener(
    'abort',
    () => {
      clearInterval(timer)
      input.disconnect()
      meter.disconnect()
      track.stop()
    },
    { once: true },
  )
  return track
}
