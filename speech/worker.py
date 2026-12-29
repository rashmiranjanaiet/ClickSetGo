"""One Metal inference loop. The reader thread can cancel an active turn."""
import base64
import json
import os
import queue
import sys
import threading
import time
import traceback
from contextlib import closing

from download import ROOT

protocol = sys.stdout
sys.stdout = sys.stderr
os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['TOKENIZERS_PARALLELISM'] = 'false'

import mlx.core as mx
import numpy as np
from mlx_audio.tts.utils import load_model

inbox = queue.Queue()
running = {}


def emit(**message):
    print(json.dumps(message, separators=(',', ':')), file=protocol, flush=True)


def receive():
    for line in sys.stdin:
        job = json.loads(line)
        if 'cancel' in job:
            stopped = running.get(job['cancel'])
            if stopped is not None:
                stopped.set()
        else:
            stopped = running[job['id']] = threading.Event()
            inbox.put((job, stopped))
    for stopped in list(running.values()):
        stopped.set()
    inbox.put(None)


def shorten_silence(wave, quiet):
    # Measure 10 ms windows across packet boundaries. Leave speech, audible
    # breaths and normal pauses intact, taper only long stretches of silence.
    frames = wave.size // 240
    blocks = wave[:frames * 240].reshape(frames, 240)
    keep = np.ones(frames, dtype=bool)
    for i, energy in enumerate(np.mean(blocks * blocks, axis=1)):
        quiet = quiet + 1 if energy < 0.0015 ** 2 else 0
        if quiet > 30:
            keep[i] = quiet <= 94 and quiet % 4 == 0
    if not keep.all():
        wave = np.concatenate((blocks[keep].reshape(-1), wave[frames * 240:]))
    return wave, quiet


def synthesize(model, job, stopped):
    start = time.perf_counter()
    samples = 0
    first = None
    quiet = 0
    # Keep delivery reproducible for a given preset and script, including
    # after the idle worker restarts. The model still samples each audio code.
    mx.random.seed(7)
    for phrase in job['phrases']:
        if stopped.is_set():
            break
        count = len(phrase.split())
        chunks = model.generate_custom_voice(
            text=phrase, speaker=job['speaker'], language='english',
            instruct=job['instruction'], stream=True, streaming_interval=0.24,
            temperature=0.62, top_p=0.94, top_k=40, repetition_penalty=1.05,
            max_tokens=min(780, 38 + max(count*11, len(phrase)*2)),
        )
        with closing(chunks):
            for result in chunks:
                if stopped.is_set():
                    break
                if not result.samples:
                    continue
                if result.sample_rate != 24000:
                    raise RuntimeError('Expected 24 kHz mono audio')
                wave = np.asarray(result.audio, dtype=np.float32).reshape(-1)
                if not np.isfinite(wave).all():
                    raise RuntimeError('Invalid audio samples')
                wave, quiet = shorten_silence(wave, quiet)
                if not wave.size:
                    continue
                pcm = (np.clip(wave, -1., 1.) * 32767).astype('<i2')
                if first is None:
                    first = time.perf_counter()-start
                samples += pcm.size
                emit(id=job['id'], pcm=base64.b64encode(pcm).decode('ascii'))
    if not samples and not stopped.is_set():
        raise RuntimeError('Empty waveform')
    emit(id=job['id'], done=True, cancelled=stopped.is_set(),
         first_ms=round((first or 0)*1000), total_ms=round((time.perf_counter()-start)*1000),
         duration_ms=round(samples/24), peak_mb=round(mx.get_peak_memory()/1048576),
         active_mb=round(mx.get_active_memory()/1048576))


def main():
    threading.Thread(target=receive, daemon=True).start()
    if not mx.metal.is_available():
        raise RuntimeError('Apple Metal is unavailable')
    mx.set_default_device(mx.gpu)
    mx.set_cache_limit(256*1024**2)
    mx.set_memory_limit(5*1024**3)
    start = time.perf_counter()
    model = load_model(str(ROOT))
    if model.tokenizer is None or model.speech_tokenizer is None:
        raise RuntimeError('Qwen tokenizers are unavailable')
    # CustomVoice uses preset speakers and only the decoder.
    if getattr(model.speech_tokenizer, 'encoder_model', None) is not None:
        model.speech_tokenizer.encoder_model = None
    mx.clear_cache()
    emit(ready=True, device=str(mx.default_device()), load_ms=round((time.perf_counter()-start)*1000))
    while (item := inbox.get()) is not None:
        job, stopped = item
        try:
            synthesize(model, job, stopped)
        except Exception as exc:
            traceback.print_exc()
            emit(id=job['id'], error=type(exc).__name__)
        finally:
            running.pop(job['id'], None)
            model.speech_tokenizer.decoder.reset_streaming_state()


if __name__ == '__main__':
    try:
        main()
    except BrokenPipeError:
        pass
