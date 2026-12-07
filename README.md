# CodeDuel AI — FYP Implementation (30%)

Live AI mock interview platform. **Nova**, an AI interviewer character, asks questions out loud, listens, asks follow ups, and scores the candidate on a published rubric (50% behaviour, 50% answers).

**No LLM API is used.** Follow ups, hints and feedback are retrieved from a curated knowledge base with RAG (ChromaDB + local sentence-transformer embeddings). A small local model (Qwen2.5 1.5B, runs on this computer) only rephrases Nova's small talk so she does not repeat fixed lines; questions and follow ups are always spoken word for word from the knowledge base.

## What is implemented

| Module | Feature |
|---|---|
| M1 Auth | Sign up, log in, JWT, profile page (details, picture upload, password change), side menu |
| M3 Interview setup | Topic (6), level (3), 1–5 questions, lobby with camera/mic/speaker check |
| M4 AI interviewer | Nova as an animated AI orb that reacts while speaking, listening and thinking, with a natural neural voice (Kokoro, runs in the browser), speech to text (hands free), follow ups that first tell the candidate which concept was weak, hints, repeat, skip, camera nudges |
| M4 Integrity | Informed consent (with an accessible option) before any camera or mic use. Camera: face presence, multiple faces, head and eye direction, identity consistency, frozen video, optional liveness check. Microphone: speech without lip movement, second voice (no recording, accent never judged). Browser: tab, focus, full screen, duplicate tab, copy, paste, screenshot keys. Verification question after a very strong answer. Central event service with confidence caps, dedupe and encrypted evidence; configurable 0 to 100 risk score (Low, Moderate, High, Critical) that never auto disqualifies. See `docs/INTEGRITY.md` |
| Recruiter review | Live monitoring status, risk breakdown, event timeline with evidence, dismiss with reason, investigate, notes, final review status, JSON and CSV export (`/recruiter`, role recruiter or admin) |
| M4 Behaviour | Face-API.js in the browser: presence, eye contact (landmarks), composure. Video never uploaded |
| M5 Evaluation | RAG similarity, concept coverage (keyword + semantic), communication clarity |
| M5 Rubric | 6 criteria, 4 level BARS scale, documented in `docs/RUBRIC.md` |
| M6 Report | Total score, rubric breakdown, feedback from knowledge base, per question review, model answers, transcript |
| M11 Question bank | 54 questions (6 topics × 3 levels × 3), 216 concepts with follow ups and notes |

## Folder structure

```
fyp implementation/
├── docs/RUBRIC.md                 scoring rubric and justification
├── backend/                       FastAPI
│   └── app/
│       ├── main.py                app start: tables, seed, RAG index
│       ├── core/                  config, database, JWT security
│       ├── data/questions/*.json  question bank + concept knowledge (edit here)
│       ├── models/                database tables
│       ├── schemas/               request / response shapes
│       ├── routes/                auth.py, interview.py, questions.py
│       └── services/
│           ├── rag.py             ChromaDB vector store: index + retrieve
│           ├── evaluator.py       scores one answer (concepts, accuracy, clarity)
│           ├── interviewer.py     Nova: conversation logic (follow up, hint, skip…)
│           ├── llm.py             local Qwen model that rephrases Nova's small talk
│           ├── rubric.py          rubric weights, levels, descriptors
│           ├── report.py          final report + RAG feedback
│           └── seed.py            loads JSON into DB
└── frontend/                      Next.js 14 + Tailwind
    └── src/
        ├── app/                   pages: / (landing), auth, dashboard, setup,
        │                          session/[id] (lobby), interview/[id] (live), report/[id], profile
        ├── components/
        │   ├── landing/           landing page sections
        │   ├── interview/         NovaAvatar (animated AI orb), ChatPanel, CameraTile
        │   ├── ContentGuard.tsx   blocks copy, paste, screenshots keys
        │   └── ui/                Button, Logo, AppHeader (side menu), UserAvatar, Reveal
        ├── hooks/                 useAuth, useFaceMonitor, useVoice, useIntegrity
        └── lib/                   api.ts (backend calls + types), nova.ts (Kokoro voice)
```

## Run

Backend (first start takes ~10 s to build the RAG index):
```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Optional, once: download Nova's local model (about 3 GB). Without it Nova uses template sentences.
```bash
python -c "from huggingface_hub import snapshot_download; snapshot_download('Qwen/Qwen2.5-1.5B-Instruct')"
```
Set `LLM_ENABLED=false` in `backend/.env` to turn it off.

Frontend:
```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000 in **Chrome or Edge** (needed for voice input) and allow camera and microphone. The first visit downloads Nova's voice model (about 100 MB, cached after that). Until the voice is ready, the browser voice is used.

Make a recruiter account (sign up first, then):
```bash
cd backend && python -m app.scripts.make_recruiter someone@example.com
```

Tests:
```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest tests -q
cd frontend && npm test
```

## Interview flow

1. Setup → choose topic, level, questions
2. Lobby → meet Nova, read how monitoring works and give consent (or choose the accessible option), check camera, mic and speakers, optional liveness check
3. Live interview → Nova speaks, you answer by voice or typing. For a missed concept Nova first says which concept was weak, then asks up to 2 follow ups. Say "hint", "repeat" or "skip" any time. Stay on the tab: leaving for more than 3 seconds deducts marks
4. Report → rubric score with explanation, integrity deductions with reasons
5. Recruiter → reviews the risk score and timeline, dismisses false alarms, records a decision
