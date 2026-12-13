# CLAUDE.md: CodeDuel AI (FYP) handover

Read this first. It records everything built and decided so far, so a new Claude session can carry
on without starting over. Last updated: 13 Dec 2026.

---

## 1. Who you are working with

- **Owner:** Awais, BSCS student at COMSATS University Islamabad. This is the Final Year Project (FYP).
- **Language:** Awais writes in **Roman Urdu** (sometimes English or Hindi script). **Reply in Roman Urdu.**
  Keep code, file names and technical terms in English.
- **Style he wants:** "100% like a human, professional, in a flow". He tests by running a real
  interview and sending screenshots. When something breaks he wants it fixed fast and fully.
- **Standing rules:**
  - **Never commit or push unless he asks.** When he asks, he wants it on GitHub `main`.
  - **Never print or commit secrets.** The Groq key lives in `backend/.env`, which is gitignored.
  - He accepts third-party terms and posts to Instagram or WhatsApp himself. Claude only prepares files.
  - After backend code changes, **restart the backend**. It runs without `--reload`.
  - Tell him honestly what was not tested in Chrome. The built-in browser has no mic or camera.

## 2. The product

**CodeDuel AI** is a live AI mock interview platform for CS students.

- **Nova** is an AI interviewer with an animated orb avatar. She asks questions out loud, listens to
  spoken answers, asks follow-ups, gives hints and closes like a person.
- She scores the candidate on a published rubric, split into a **behaviour** part and an
  **answers** part. The candidate chooses the split.
- Topics: OOP, DSA, DBMS, CN (Computer Networks), OS, and more. Levels: Easy, Medium, Hard.
  Each interview has 1 to 5 questions.
- Integrity (proctoring) system:
  - Consent before any camera or mic use.
  - Face presence, looking away, extra people, second voice, tab switching, copy and paste.
  - A risk score, and a recruiter review panel.
- After the interview: a report page with total score, 6 criteria, per-question review, feedback
  and the full transcript.

> The README.md still says "No LLM API is used". **That is outdated.** Nova now uses Groq (see §5).
> Scores still come from local code only.

## 3. Repository and paths

- Git repo: `/Users/awais/DISK D/CUI'27 (BSCS)/Fyp/fyp implementation/`
- GitHub: `https://github.com/AwaisAliAsad/CODEDUELAI`, branch `main`.
  - `voice-scoring-ui-update` also exists. It was fast-forwarded into `main` at commit `8167b3c`.
- **Uncommitted right now:** all work after `8167b3c`, listed in §9. It is not pushed. Ask Awais
  before committing.
- Launch config for the Claude desktop preview: `Fyp/.claude/launch.json`
  - `backend`: `cd "fyp implementation/backend" && ANONYMIZED_TELEMETRY=False .venv/bin/uvicorn app.main:app --port 8000`
  - `frontend`: `cd "fyp implementation/frontend" && npm run dev` (port 3000)
- Marketing files, outside the repo: `Fyp/Insta Data/` (see §10).

```
fyp implementation/
├── backend/   FastAPI + SQLite (codeduel.db) + ChromaDB (chroma_db/) + Python 3.9 venv (.venv)
│   ├── app/core/       config.py (settings from .env), database.py (add_missing_columns at startup), security (JWT)
│   ├── app/models/     user, interview (InterviewSession), question, evaluation (AnswerEvaluation)
│   ├── app/routes/     auth, interview, questions, recruiter
│   ├── app/schemas/    pydantic request/response models
│   ├── app/data/questions/*.json   seeded question bank with concepts (name, aliases, followup, note)
│   ├── app/services/
│   │   ├── interviewer.py  Nova's turn logic: intro, answers, follow-ups, hints, skip, repeat, closing
│   │   ├── gpt.py          Groq/Gemini/OpenAI client: questions, interviewer_turn, intro_turn,
│   │   │                   judge_concepts, speech (studio voice + daily quota), transcribe (Whisper)
│   │   ├── evaluator.py    local scoring: concept coverage, similarity, communication clarity
│   │   ├── rubric.py       6 criteria, weights, split_for(behaviour_weight), MIN 10 / MAX 90
│   │   ├── report.py       final report + feedback text
│   │   ├── phrases.py      Nova's prepared lines (used when no AI key, and for fixed lines)
│   │   ├── rag.py          ChromaDB + all-MiniLM-L6-v2 embeddings
│   │   └── integrity/      events, risk scoring, verification question (answer_check.py)
│   └── tests/              pytest (67 passing)
├── frontend/  Next.js 14 + Tailwind + TypeScript
│   ├── src/app/            pages: / landing, auth, dashboard, setup, session/[id] (lobby),
│   │                       interview/[id] (live), report/[id], profile, recruiter, privacy, terms
│   ├── src/components/interview/  NovaAvatar, avatars/ (Bondu styles), CameraTile, ChatPanel,
│   │                       ConsentCard, MonitorStrip, VoicePicker, VoicePortrait
│   ├── src/hooks/          useVoice (speaking + listening + turn taking), useAudioMonitor,
│   │                       useFaceMonitor (face-api.js), useProctoring, useBrowserMonitor, useAuth
│   ├── src/lib/            nova.ts (Nova's voice playback), whisper.ts (AnswerRecorder + MIC_CONSTRAINTS),
│   │                       voicePref.ts, api.ts, turnTaking.ts, voiceCommands.ts, proctor/
│   ├── public/voices/*.bin Kokoro voice files served locally
│   ├── public/bondu-gallery.html, public/instagram-posts.html  (marketing pages, not app pages)
│   └── tests/              node --test (30 passing)
└── docs/      RUBRIC.md, INTEGRITY.md
```

## 4. Run and test

```bash
# Backend (port 8000)
cd "fyp implementation/backend"
ANONYMIZED_TELEMETRY=False .venv/bin/uvicorn app.main:app --port 8000

# Frontend (port 3000)
cd "fyp implementation/frontend"
npm run dev

# Tests
cd backend  && ANONYMIZED_TELEMETRY=False .venv/bin/python -m pytest tests -q   # 67 pass
cd frontend && npx tsc --noEmit -p . && npm test                                 # 30 pass
```

**Gotchas**

- Frontend tests use plain `node --test`, which does **not** understand the `@/` path alias. A lib
  file imported by a test, such as `whisper.ts`, must use relative imports or nothing from `@/`.
- Restart the backend after model or service changes. New DB columns are added at startup by
  `add_missing_columns`.
- Reading a session from Python:
  `from app.services.report import build_report; build_report(db, db.get(InterviewSession, ID))`.
  This is how reports such as `/report/70` were reviewed: read the transcript and scores directly.
- Interviews must be tested in **Chrome**. Ask Awais to press **Cmd+Shift+R** after frontend
  changes, and for a console screenshot (**Cmd+Option+J**) if something breaks.

## 5. How Nova works (important design)

### Conversation (backend `interviewer.py`)

- With an AI key, `gpt.interviewer_turn()` classifies each candidate message and writes Nova's line.
  - Intents: answer, incomplete, ready, repeat, cant_hear, clarify, question, hint, skip, wait,
    complaint, chat.
- **The plan, not the model, decides the flow.** Server-side guards in `_gpt_reply`:
  - `MOVE_ON` regex ("move on", "next question", "skip"): the interview really advances.
  - `CANT_HEAR` regex ("can you hear me", "why did you stop"): Nova says "Yes, I can hear you" or
    "Sorry about that", then repeats the **real** question word for word.
  - Nova may not invent questions. `_strip_questions` removes question sentences from model text.
    Repeats use the stored prompt.
  - No "that's a wrap" while questions remain (`WRAP_UP`). A hint that says "let's move on" moves on.
- Intro step: "tell me about yourself". `_intro_reply` / `gpt.intro_turn`.
  - Nova greets **only by the account name**, because speech recognition mishears names.
  - She never invents facts the candidate did not say.
  - "I can't hear you" during the intro repeats the intro question. It never says "Mm-hmm, go on".
- Follow-ups: at most `MAX_FOLLOWUPS`. A verification question is asked after a very strong answer.
- Without an AI key: the offline RAG interviewer, using phrases.py and the knowledge base.

### Scoring (backend `evaluator.py`, `rubric.py`, `report.py`)

- **Scores never come from GPT.** The rubric is computed locally. Criteria:
  - Behaviour: face presence, eye contact, composure.
  - Answers: concept coverage, technical accuracy, communication clarity.
- Concept coverage has three signals:
  1. Keyword or alias match. Words already in the question prompt **do not count**: repeating
     "O(1)" is not an explanation.
  2. Meaning match: sentence embeddings against the concept note, threshold 0.55. This is
     **skipped when the AI judge ran**, because it credited wrong answers.
  3. `gpt.judge_concepts()`: Groq says which concepts are explained, and **each one needs a quote
     found in the answer**, otherwise it is rejected.
     - It runs in parallel with Nova's reply (`_JUDGES` thread pool), so it adds no wait.
     - On failure, the local checks alone score the answer.
- Score split: `behaviour_weight` per session, 10 to 90, default 50.
  - The candidate sets it in the lobby with a slider. It saves through `POST /session/{id}/weights`
    and is locked once the interview starts.
  - `split_for()` clamps it.
- Report feedback lists "explained well" only for answers with concept ≥ 60 **and** accuracy ≥ 55.
  Otherwise it says "You touched on …, but the answers need more depth". Tips are de-duplicated.

### Voice output (frontend `lib/nova.ts`, `hooks/useVoice.ts`)

There are three voices. **One voice per interview, never switching back and forth.**

1. **Studio** (cloud): Groq Orpheus through the backend.
   - Free daily limit of about 3600 characters, tracked in `backend/.voice_usage.json`.
   - When it is used up, the picker shows "Not available today".
2. **On-device**: Kokoro through HeadTTS in the browser.
   - WebGPU first, then WASM. Model about 90 MB. Voice `.bin` files live in `public/voices/`.
   - Voices: af_heart, af_bella (default), af_nicole, bf_emma, am_michael, am_adam, bm_george.
   - **Every synthesize call passes `voice` explicitly.** A line prefetched in another voice is
     regenerated in the chosen one (`jobVoice` map).
3. **Browser** `speechSynthesis`: the last resort.

Choosing and falling back:

- The voice is chosen on the setup page (`VoicePicker`) and saved in localStorage
  (`codeduel_nova_voice` = `studio:id` or `device:id`).
- Kokoro stall rule:
  - First audio of a line has 8 s; later chunks have 2.5 s.
  - If late, Nova finishes the line **at once** with the browser voice, and `tts = null` keeps the
    browser voice for the rest of that interview. One switch only.
  - The next interview or `loadVoice()` gives Kokoro a fresh chance.
  - Setup-page samples wait longer (30 s first, 10 s next) and never switch the voice off.
- Preview results are `"ok" | "slow" | "failed"`. "slow" shows "The voice is still getting ready.
  Press play again in a few seconds."
- Line safety limit: `15 s + 0.8 s × words`. Nova can never stay "Speaking" forever.
- Audio routing:
  - Playback goes AudioContext → analyser → MediaStreamDestination → hidden `<audio>` element,
    which follows output-device changes.
  - If `play()` is blocked, it falls back to `audioCtx.destination`.
  - `novaLevel()` drives the orb animation.

### Listening (frontend `useVoice.ts`, `whisper.ts`, interview page)

- Chrome Web Speech API (`webkitSpeechRecognition`) for live captions and turn taking.
- **Whisper** on the server (`interviewApi.transcribe`) replaces the final text. It handles
  technical words better.
- Watchdog every 2 s: recognition silent for 15 s is restarted (`keepAlive`).
- **VAD rescue:** if the mic level shows speech (≥ 700 ms) then 1.8 s of quiet, but the browser
  recognised nothing, the recorder audio is sent to Whisper (9 s limit).
- `recorder.finish()` gives up after 1.5 s.
- Echo: Nova's own voice coming back through the mic is filtered in software (`isEcho`).
  The audio monitor ignores sound while Nova speaks plus 2 s (`novaTailMs: 2000`).

**Mic settings, a key lesson:** `MIC_CONSTRAINTS` in `lib/whisper.ts` is shared by every stream.
- `echoCancellation: false` is **deliberate**. With it on, macOS voice processing ducked Nova's
  audio after the first line on laptop speakers: the orb moved but nothing was heard.
- Tried both ways. With it off, audio works. Do not turn it back on.

## 6. UI work done

- New brand: CodeDuel logo (two brackets facing off with a spark); a dark editorial UI with lime
  accent `#B8F36B` / `#C8F26D`.
- Redesigned auth, dashboard, setup, lobby, consent and interview screens.
- The interview end screen shows a loader ("Interview ended · Saving your answers…"), then
  "You have completed the interview" and a **See report** button. It does not redirect
  automatically.
- Lobby has a score-split slider: "{v}% Behaviour / {100−v}% Answers", step 5, range 10–90.
- **Bondu** avatar styles for Nova: `public/bondu-gallery.html` shows 10 animated options
  (Bondu 1–10). Bondu 1 is the app's current halo style. **Awais has not picked a final one yet.**
- VoicePicker has portraits per voice and studio/on-device sections.

## 7. Bug history (what broke and how it was fixed)

| Symptom Awais reported | Cause | Fix |
|---|---|---|
| Nova stuck on "Speaking" | AudioContext resume / Kokoro hung | resume raced with 1.5 s timeout, per-line limit, `play()` safety timer |
| Stuck on "Listening", mic bar empty | speech recognition died silently | stale restart (15 s), `finish` timeout, VAD + Whisper rescue |
| Orb talks, no sound after line 1 (laptop speaker) | macOS echo-cancellation ducking | `echoCancellation: false` everywhere (§5) |
| Voice changing line to line | Kokoro slow → browser voice for one line → back | one permanent switch per interview |
| Stopped mid-sentence "Hi Awais, welcome. My name" | Kokoro stalled while face model loaded | finish the line with the browser voice within 2.5 s |
| Lobby: "could not load the on-device voice" | 8 s limit hit during first model load | samples wait 30 s; "slow" vs "failed" messages |
| Chosen voice ignored, default Kokoro voice played | HeadTTS uses its last global voice | pass `voice` on every synthesize call |
| Report 70: flow broke after hint, invented polymorphism question, early "that's a wrap" | model drove the flow | server-side guards (§5) |
| "I can't hear you" → "Mm-hmm, go on" | intro treated it as an incomplete answer | can't-hear check in intro |
| Report 71: correct BST answer marked missing; "Hi David" | weak embedding match; misheard name | quote-checked concept judge; account name only |
| False "A different voice" HIGH flag | Nova's echo in the mic | 2 s tail after Nova speaks |

## 8. Known open points and ideas

- Not yet verified in Chrome: the latest voice-choice fix, the concept judge in a live run, and the
  2.5 s stall rule. Ask Awais for a run and the report link (`http://localhost:3000/report/<id>`).
- Whisper mishears names and places ("Qomsat" for COMSATS, "Masjur" for masters). A Whisper
  `hint` with COMSATS, the account name and topic words would help.
- README.md is outdated about "no LLM". Update it if Awais asks.
- Groq studio voice daily limit: when it is used up, only on-device voices work until it resets.
- The marketing HTML pages in `frontend/public` are committed but are not app pages. Ask before
  removing them.

## 9. Uncommitted changes since commit 8167b3c (not pushed)

- `backend/app/services/interviewer.py`:
  - MOVE_ON / CANT_HEAR / WRAP_UP / NEXT_TALK guards and `_strip_questions`;
  - intro can't-hear handling;
  - concept judge running in parallel.
- `backend/app/services/gpt.py`: `judge_concepts` + `JUDGE_SYSTEM`; intro prompt uses the account name only.
- `backend/app/services/evaluator.py`: question words do not count; `judged` parameter; meaning match skipped when the judge ran.
- `backend/app/services/report.py`: honest strengths, de-duplicated tips.
- `backend/tests/test_gpt_interviewer.py`: tests for move-on, can-you-hear-me, no early wrap, intro can't-hear, quote-checked judge, question words.
- `frontend/src/lib/nova.ts`: stall timeouts, permanent single switch, sample timings, explicit voice per call, `jobVoice`, preview status.
- `frontend/src/hooks/useVoice.ts`: no second Kokoro retry, line limit.
- `frontend/src/lib/whisper.ts`: `MIC_CONSTRAINTS` with echo cancellation off.
- `frontend/src/lib/proctor/detectors.ts`: `novaTailMs` 2000.
- `frontend/src/components/interview/VoicePicker.tsx`: slow vs failed messages.

## 10. Marketing work (Instagram), outside the app

- Brand system for posts:
  - Fonts: Instrument Serif, Inter Tight, JetBrains Mono.
  - Colours: ink `#0A0A09`, paper `#EFEDE6`, lime `#C8F26D`.
  - Slides 1080×1350.
- 5 posts, one every 3 days at 8 PM PKT: Intro (Dec 10), DSA listicle (Dec 13), Myths (Dec 16),
  Build story (Dec 19), Process quiz (Dec 22).
- Source page: `frontend/public/instagram-posts.html`. `?post=N&slide=M` renders one slide at full
  size for export with headless Chrome.
- Exported: `Fyp/Insta Data/Post 1 - The interviewer that talks back/`, containing
  `slide-1..6.png`, `caption.txt`, and `WhatsApp/` (a PDF plus JPGs).
- Posts 2–5 are not exported yet.
- The `instagram-skills` plugin is enabled in `~/.claude/settings.json` (marketplace
  `sergebulaev/instagram-skills`).

## 11. How to continue

1. Start both servers (§4), then check `curl localhost:8000/api/interview/rubric` and `curl localhost:3000`.
2. When Awais sends a report link or a screenshot, read the session from the DB (§4) and list what
   went wrong: flow, voice, scores, flags. Then fix all of it, add tests, run both suites,
   restart the backend, and reply in Roman Urdu with what changed and what is untested.
3. Commit and push only when he asks.
