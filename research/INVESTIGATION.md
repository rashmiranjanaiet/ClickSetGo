# What happens in ClickSetGo’s public voice demo?

The public experience combines a phone callback form with an example voice console. The browser prepares a contact, optional company context and a configured agent. Client code expects a separate call service to initiate the call and return a monitor session. A browser bundle alone cannot tell us how that service handles audio, stores data or decides what to say.

## Investigation log

| Question | Evidence | Finding and confidence |
| --- | --- | --- |
| What can a visitor do? | [Demo](https://www.clicksetgo.app/demo), REA run A | Observed in Chromium. The page asks for a phone number, name, email and six code characters. Calling is disabled initially. SMS marketing consent is optional. |
| What is optional? | REA run B | Observed. Expanding the optional group reveals website and company fields. The run stopped there. |
| What does the frontend prepare? | Static analysis C and local source analysis D | The public JavaScript contains code for contact submission, company context, agent instructions, voice and first message selection. Code paths can differ by use case. |
| How does monitoring begin? | C, the handler near offsets 54,200 and 58,200 of the shared demo script | Inferred from the success and error branches. The client waits for a call identifier and monitor authorization before navigating to monitoring. Neither branch was executed against the service. |
| What happens during a live call? | [Homepage](https://www.clicksetgo.app/), [transcript feature](https://www.clicksetgo.app/features/detailed-transcripts), [scheduling example](https://www.clicksetgo.app/solutions/healthcare-practices) | The site illustrates speaker turns, interruption handling, booking and searchable records. The underlying speech engine, server behavior, external calendars and production accuracy remain unknown. |

### Evidence references

- A · `ev_2858a98e97f864a74db5e747d4c1910a5a8e35aed6809f1b7425dc229ea9f976`
- B · `ev_7c21f09486e86a2eb6d2065c819eada84509d00c3703a9b4f0900a11e1e14697`
- C · `ev_3febd8b2e75b6ca4e66325a37ba72bdc8fd016bca2b8f7f192ca456167fbeb0c`
- D · The local REA 7.1.0 web bundle analyzer in `../rea-main` parsed the shared script as text. [Evidence metadata](rea-evidence.json) records the exact input digest, selected locations, browser step results and coverage.

REA launched temporary Chrome profiles for A and B and closed them. C covered three selected public JavaScript files from a five-file inventory. REA reported partial application and semantic coverage. D used the supplied source module `src/domain/webBundleAnalyzer.ts` with locally available dependencies in a temporary build. No changes to the REA tree were needed. The supplied screenshot showed Hopper with an empty document. This target is a website, so no native disassembly was needed.

No account was used. No personal details or codes were entered on ClickSetGo. No callback was requested. No original site scripts, credentials, artwork or backend dependencies are included in Voxline.

## Implementation choices

Voxline puts the interactive console first. The default path uses browser speech and text so you can try it without a telephone provider. The second path reproduces the contact, code, optional context and call monitor sequence. It uses a random temporary preview code locally or a provider-verified code with an explicitly enabled test number. The preview code only demonstrates the interaction.

The server uses independent scheduling rules with explicit confirmation, a unique slot constraint and local SQLite storage. Callers can interrupt playback, use guided replies, search previous conversations, download text reports and export calendar events. Company websites are treated as supplied text. The app does not crawl them. Public descriptions of [campaigns](https://www.clicksetgo.app/features/campaigns) and [recurring reports](https://www.clicksetgo.app/features/email-reports) describe separate features outside this callback demo.

## Local verification

REA also loaded the packaged local build in a fresh Chromium profile, waited for the call control, selected Restaurant and verified that Milo, Olive & Oak and the two dining prompts appeared. That replay (`ev_2ad1f1ccfad8054bbc7d1cd4a4c64e1561fbbed73e0b884137d151ed9e02d63d`) tested the local interface only. The separate browser test in `tests/browser.js` exercises a full conversation and booking against a disposable database.
