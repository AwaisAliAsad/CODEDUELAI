# CodeDuel AI — FYP Implementation (30%)

Live AI mock interview platform. **Nova**, an AI interviewer character, asks questions out loud, listens, asks follow ups, and scores the candidate on a published rubric (50% behaviour, 50% answers).

**No LLM API is used.** Follow ups, hints and feedback are retrieved from a curated knowledge base with RAG (ChromaDB + local sentence-transformer embeddings).

## What is implemented

| Module | Feature |
|---|---|
| M1 Auth | Sign up, log in, JWT |
| M3 Interview setup | Topic (6), level (3), 1–5 questions, lobby with camera/mic/speaker check |
| M4 AI interviewer | Nova avatar, text to speech, speech to text (hands free, auto send after a pause), follow ups, hints, repeat, skip, camera nudges |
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
│           ├── rubric.py          rubric weights, levels, descriptors
│           ├── report.py          final report + RAG feedback
│           └── seed.py            loads JSON into DB
└── frontend/                      Next.js 14 + Tailwind
    └── src/
        ├── app/                   pages: / (landing), auth, dashboard, setup,
        │                          session/[id] (lobby), interview/[id] (live), report/[id]
        ├── components/
        │   ├── landing/           landing page sections
        │   ├── interview/         NovaAvatar, ChatPanel, CameraTile
        │   └── ui/                Button, Logo, AppHeader, Reveal
        ├── hooks/                 useAuth, useFaceMonitor, useVoice
        └── lib/api.ts             all backend calls + types
```

## Run

Backend (first start takes ~10 s to build the RAG index):
```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Frontend:
```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000 in **Chrome or Edge** (needed for voice input) and allow camera and microphone.

## Interview flow

1. Setup → choose topic, level, questions
2. Lobby → meet Nova, check camera, mic and speakers
3. Live interview → Nova speaks, you answer by voice or typing. Missed concepts get up to 2 follow ups. Say "hint", "repeat" or "skip" any time
4. Report → rubric score with explanation
