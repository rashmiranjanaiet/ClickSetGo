# Voxline

A local voice agent playground inspired by the [ClickSetGo demo](https://www.clicksetgo.app/demo). See the [investigation and evidence](research/INVESTIGATION.md) for the observed workflow and the choices behind this implementation.

## Open on this Mac

Double-click **Start Voxline.command**. It opens the local app in your browser. Keep the Terminal window open while using it. Press Control-C in the window to stop the server.

The default address is [http://127.0.0.1:4173](http://127.0.0.1:4173). Use Chrome for speech input. If your browser lacks recognition or microphone access, use the message field and quick replies.

## Local speech

Start call uses [Qwen3-TTS CustomVoice 1.7B 4-bit](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit) on Apple Metal. Tap the microphone once to start hands-free input and speak over a reply to interrupt it. Speech output stays on this Mac. Browser recognition may use an online service. Agent settings let you preview individual speakers. Speed is a natural-language pacing instruction, so the exact rate varies.

On this Mac the environment and weights are already installed. For another Apple Silicon machine, create `.venv` with Python 3.12, run `.venv/bin/python -m pip install -r speech/requirements.txt` and then `.venv/bin/python speech/download.py`. One worker warms the opening greeting, caches up to 8 MiB of completed audio in RAM and exits after 15 idle minutes. Set `VOXLINE_PREWARM=off` for on-demand startup.

## Optional ElevenLabs playback

1. Open [Agent settings](http://127.0.0.1:4173/#voice). Select ElevenLabs as the speech engine. Create an [ElevenLabs API key](https://elevenlabs.io/app/developers/api-keys) with **Voices** read access and **Text to Speech** access. Enter it in the masked field on your own computer and click **Connect**.
2. Pick a voice, set the speed, click **Preview**, then **Save changes**. Repeat the selection for each scenario you want to personalize. The list comes from [your ElevenLabs account](https://elevenlabs.io/docs/api-reference/voices/search).
3. The server keeps the key in memory until disconnected or restarted. For a persistent configuration, use a private `.env` file with `ELEVENLABS_API_KEY`. With a speech-only key, set `ELEVENLABS_VOICE_ID` too. That pins a single voice without listing the account. Disconnect disables an environment key until the next restart.

[ElevenLabs speech generation](https://elevenlabs.io/docs/api-reference/text-to-speech/stream) receives the text of previews and spoken replies, which may include a caller’s name or appointment. It uses your credits. The default [Flash v2.5 model](https://elevenlabs.io/docs/overview/models) streams MP3 for browser playback. Switch back to Local at any time.

## Try a booking

1. Select **Receptionist**, then **Start call**. Tap the mic and say “Can I book an appointment Thursday morning?” or choose **Book an appointment**.
2. Choose a time, then **Confirm booking**. Times follow the server computer’s clock. All businesses and appointments are fictional.
3. Select **End call**. In **Bookings**, download an iCalendar event or cancel the reservation. In **Call history**, search the transcript and export a text report.
4. Try **Restaurant** to test party sizes. Open **Agent settings** to change the greeting, business information, voice and speed. Hands-free mode is optional and begins after you tap the microphone. You can tap the microphone to interrupt a reply.

**Try by phone** starts a callback preview by default. Use sample details like Alex Lee, +1 202 555 0104 and alex@example.com. Enter the six digits displayed in the dialog. The preview runs in the browser and places no call. The displayed code demonstrates the interaction and does not verify ownership.

## Run from source

Use Node.js 22.18 or newer and npm. From this folder on a fresh checkout, run the following commands.

```sh
npm ci
npm run build
npm start
```

Use `npm run dev` for Vite development with the same local API. Run one server at a time per port. Run `npm test` for server tests and `npm run build && npm run test:browser` for the installed Chrome browser. Tests use isolated data and substitute test doubles for speech and paid providers.

## Optional connections

Copy `.env.example` to `.env`, set only the features you want and restart the server. Keep credentials in that local file. Provider charges may apply.

- **Free-form answers** — Set `VOXLINE_AI=on` and supply `OPENAI_API_KEY`. The [OpenAI Responses API](https://developers.openai.com/api/docs/quickstart) handles questions outside the local rules. It receives the profile, recent conversation and current message. Local rules still handle booking and confirmation. The default text model is [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini).
- **Real callbacks to one test number** — Set `VOXLINE_PHONE=on`, Twilio account SID and auth token, a [Verify service](https://www.twilio.com/docs/verify/api/verification-check) with six-digit SMS codes, a voice-enabled caller ID in `TWILIO_FROM` and your test recipient in `CALLBACK_TO`. Use full international numbers with a leading plus sign. Set `PUBLIC_WEBHOOK_ORIGIN` to your public HTTPS origin without a trailing slash. Forward only POST requests for `/hooks/<id>/voice` and `/hooks/<id>/status` and GET requests for `/hooks/audio/<token>.wav` or `.mp3` to this local server. Preserve paths and form bodies. The server checks [Twilio signatures](https://www.twilio.com/docs/usage/webhooks/webhooks-security) and uses [speech gathering](https://www.twilio.com/docs/voice/twiml/gather) for each turn. [Twilio plays](https://www.twilio.com/docs/voice/twiml/play) the selected voice through temporary audio URLs that expire after 90 seconds. The browser follows the transcript. SMS and calling require consent in the live form. Test this configuration with your own provider account before relying on it.

## Storage and limits

This is a single-user local demo. Keep the app and its API private. It has no account system. Anybody using this local server can access the same call history. Use fictional details, especially in the healthcare scenario. Browser speech recognition may send audio to the browser vendor. The app stores no audio files.

SQLite stores transcripts, callback contact details and bookings in `.data/playground.sqlite`. Delete a call from Call history to remove its transcript and contact record. Bookings keep the caller name until canceled separately. Agent settings stay in the browser. Calendar exports are one-time files. The app does not send email, synchronize calendars, scrape websites or launch campaigns.

The local assistant uses English rules for fictional business information, weekday or relative date requests, times, and explicit confirmation. It offers up to three free slots in a 21-day window. Natural language coverage is limited. When in doubt, use the suggested replies and verify the offered date before confirming.
