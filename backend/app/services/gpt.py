"""
GPT-4o (or a free OpenAI-compatible model: Groq, Gemini) for Nova (SRS FR4.1, FR4.5, FR4.10).

Three jobs:
  generate_questions()  fresh, unique questions for each interview, with a reference
                        answer and key concepts, so the RAG evaluator can still score them
  interviewer_turn()    understands what the candidate said (an answer, half an answer,
                        "I can't hear you", "repeat that", a hint request...) and writes
                        Nova's next line like a person would say it
  speech()              natural voice with OpenAI text to speech

Used only when an API key is set (AI_PROVIDER / AI_API_KEY in .env). Every call has a timeout and raises GPTError
on any failure, so the caller falls back to the offline RAG interviewer.
Scores never come from GPT: the published rubric is computed locally (evaluator.py).
judge_concepts() only says which key concepts an answer explains, each with a quote from the
answer as evidence; the quote is checked against the answer before it counts.
"""

import json
import re
from pathlib import Path
import time
import logging
import random
from typing import Dict, List, Optional

import httpx

from app.core.config import settings

log = logging.getLogger("nova.gpt")

# Provider: (OpenAI-compatible base URL, default model)
PROVIDERS = {
    "openai": ("https://api.openai.com/v1", "gpt-4o"),
    "groq": ("https://api.groq.com/openai/v1", "openai/gpt-oss-120b"),
    "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-flash"),
}
# Free tiers have small per-model limits (Groq: 8,000 tokens a minute). When the main model is
# rate limited, the next one answers instead of dropping Nova back to the prepared flow.
BACKUP_MODELS = {"groq": ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"]}
# Nova's turn by turn replies must be fast, like a person on a call: the quickest model goes first.
# (Fresh questions are made once per interview and still use the main, strongest model.)
TURN_MODELS = {"groq": ["qwen/qwen3.8-27b", "openai/gpt-oss-20b", "openai/gpt-oss-120b"]}
TURN_TIMEOUT_S = 6.0        # FR4.10: fall back to the prepared flow if a reply takes longer
QUESTIONS_TIMEOUT_S = 45.0
TTS_TIMEOUT_S = 15.0


class GPTError(Exception):
    pass


def provider() -> str:
    name = settings.AI_PROVIDER.strip().lower()
    return name if name in PROVIDERS else "openai"


def _key() -> str:
    return (settings.AI_API_KEY or (settings.OPENAI_API_KEY if provider() == "openai" else "")).strip()


def model() -> str:
    if settings.AI_MODEL.strip():
        return settings.AI_MODEL.strip()
    return settings.OPENAI_MODEL if provider() == "openai" else PROVIDERS[provider()][1]


def enabled() -> bool:
    """An AI interviewer is configured (any provider)."""
    return bool(_key())


STT_MODELS = {"groq": "whisper-large-v3-turbo", "openai": "gpt-4o-mini-transcribe"}


def stt_enabled() -> bool:
    """Whisper speech to text is available (Groq or OpenAI)."""
    return enabled() and provider() in STT_MODELS


# Groq's free Orpheus voice needs its terms accepted once in the Groq console; until then it is
# unavailable and the browser's own voice (Kokoro) is used. Checked once, re-checked every few minutes.
GROQ_TTS_MODEL = "canopylabs/orpheus-v1-english"

# Voices the candidate can choose from on the setup page: (id, name shown, description)
VOICES = {
    "groq": [
        ("hannah", "Hannah", "Warm, female"),
        ("diana", "Diana", "Calm, female"),
        ("autumn", "Autumn", "Bright, female"),
        ("austin", "Austin", "Friendly, male"),
        ("daniel", "Daniel", "Steady, male"),
        ("troy", "Troy", "Deep, male"),
    ],
    "openai": [
        ("coral", "Coral", "Warm, female"),
        ("nova", "Nova", "Bright, female"),
        ("shimmer", "Shimmer", "Soft, female"),
        ("sage", "Sage", "Calm, female"),
        ("ash", "Ash", "Friendly, male"),
        ("echo", "Echo", "Steady, male"),
        ("onyx", "Onyx", "Deep, male"),
    ],
}


def voices() -> List[Dict]:
    """The server ("studio") voices Nova can speak with. Listed whenever the provider has them;
    `studio_status()` says whether they can be used for an interview right now."""
    if not enabled():
        return []
    return [{"id": i, "name": n, "description": d} for i, n, d in VOICES.get(provider(), [])]


def studio_status() -> Dict:
    """Whether a new interview can use the studio voices, and why not."""
    if not enabled() or provider() not in VOICES:
        return {"available": False, "note": "Studio voices need an AI key on the server."}
    left = voice_left()  # also loads the saved count
    if _quota["blocked_until"] > time.time() or (left is not None and left < settings.VOICE_INTERVIEW_CHARS):
        wait = max(0.0, _quota["blocked_until"] - time.time())
        when = f" Back in about {int(wait // 3600)} h {int(wait % 3600 // 60)} min." if wait > 0 else " It frees up over the next 24 hours."
        return {"available": False, "note": "Today's free studio voice time is used up." + when}
    if not voice_enabled():
        return {"available": False, "note": "Studio voices are not available right now."}
    return {"available": True, "note": ""}


def default_voice() -> str:
    return settings.GROQ_TTS_VOICE if provider() == "groq" else settings.OPENAI_TTS_VOICE


def _voice_id(voice: Optional[str]) -> str:
    known = {i for i, _, _ in VOICES.get(provider(), [])}
    return voice if voice in known else default_voice()
_voice_probe = {"ok": None, "at": 0.0}


def voice_enabled() -> bool:
    """A server voice is available: OpenAI, or Groq's Orpheus once its terms are accepted."""
    if not enabled():
        return False
    if provider() == "openai":
        return True
    if provider() != "groq":
        return False
    if _quota["blocked_until"] > time.time():
        return False  # daily limit reached
    now = time.monotonic()
    if _voice_probe["ok"] is None or (not _voice_probe["ok"] and now - _voice_probe["at"] > 300):
        try:
            _groq_speech("Hi.", timeout=6.0)
            _voice_probe["ok"] = True
        except GPTError as err:
            log.info("Groq voice not available, the browser voice is used: %s", err)
            _voice_probe["ok"] = False  # checked again in 5 minutes (terms, or the daily limit resetting)
        _voice_probe["at"] = now
    return bool(_voice_probe["ok"])


# Groq's daily character limit for Orpheus (a rolling 24 hours), counted here so an
# interview never runs out of voice half way
_QUOTA_FILE = Path(__file__).resolve().parents[2] / ".voice_usage.json"
_quota: Dict = {"events": [], "blocked_until": 0.0, "loaded": False}
_DAY_S = 24 * 3600


def _quota_load() -> None:
    if not _quota.get("loaded"):
        try:
            saved = json.loads(_QUOTA_FILE.read_text())
            _quota["events"] = [e for e in saved.get("events", []) if isinstance(e, list) and len(e) == 2]
            _quota["blocked_until"] = float(saved.get("blocked_until", 0.0))
        except (OSError, ValueError, AttributeError):
            pass
        _quota["loaded"] = True
    cutoff = time.time() - _DAY_S
    _quota["events"] = [e for e in _quota["events"] if e[0] > cutoff]


def _quota_save() -> None:
    try:
        _QUOTA_FILE.write_text(json.dumps({"events": _quota["events"], "blocked_until": _quota["blocked_until"]}))
    except OSError:
        pass


def _quota_use(chars: int) -> None:
    _quota_load()
    _quota["events"].append([time.time(), chars])
    _quota_save()


def _quota_hit(retry_after: float, used: Optional[int] = None) -> None:
    """Groq said the daily limit is reached: stop using its voice until it frees up, and
    take its own count of what was used (it also counts use from before this server ran)."""
    _quota_load()
    if used is not None:
        _quota["events"] = [[time.time(), used]]
    _quota["blocked_until"] = time.time() + max(60.0, retry_after)
    _quota_save()


def voice_left() -> Optional[int]:
    """Characters of server voice left today (None: no daily limit known)."""
    if provider() != "groq":
        return None
    _quota_load()
    return max(0, settings.GROQ_TTS_DAILY_CHARS - sum(e[1] for e in _quota["events"]))


def voice_for_interview() -> bool:
    """Start a new interview with the server voice only if it can last the whole interview."""
    if not voice_enabled():
        return False
    left = voice_left()
    return left is None or left >= settings.VOICE_INTERVIEW_CHARS


def _groq_speech(text: str, timeout: float = 15.0, voice: Optional[str] = None) -> bytes:
    text = text[:1200]
    body = {"model": GROQ_TTS_MODEL, "voice": voice or settings.GROQ_TTS_VOICE, "input": text, "response_format": "wav"}
    for attempt in range(3):
        try:
            r = _http().post("/audio/speech", json=body, timeout=timeout)
        except httpx.HTTPError as err:
            raise GPTError(f"speech failed: {err}") from err
        if r.status_code == 200:
            _quota_use(len(text))
            return r.content
        if r.status_code == 429:
            wait = float(r.headers.get("retry-after", "0") or 0)
            if "per day" in r.text or "TPD" in r.text or "RPD" in r.text:
                m = re.search(r"Used (\d+)", r.text)
                _quota_hit(wait, int(m.group(1)) if m else settings.GROQ_TTS_DAILY_CHARS)
                break
            if attempt < 2 and wait <= 3:
                time.sleep(max(0.5, wait))  # per-minute limit: a short wait keeps the same voice
                continue
        break
    raise GPTError(f"speech HTTP {r.status_code}: {r.text[:200]}")


_client: Optional[httpx.Client] = None


def _http() -> httpx.Client:
    global _client
    if _client is None:
        _client = httpx.Client(
            base_url=PROVIDERS[provider()][0],
            headers={"Authorization": f"Bearer {_key()}"},
            timeout=httpx.Timeout(TURN_TIMEOUT_S, connect=5.0),
        )
    return _client


def _models(fast: bool = False) -> List[str]:
    main = model()
    if fast and not settings.AI_MODEL.strip() and provider() in TURN_MODELS:
        return TURN_MODELS[provider()]
    return [main] + [m for m in BACKUP_MODELS.get(provider(), []) if m != main]


def _body(name: str, system: str, user: str, max_tokens: int, temperature: float) -> Dict:
    body = {
        "model": name,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }
    if provider() == "gemini":
        body["reasoning_effort"] = "none"  # no hidden thinking: faster replies, and it cannot eat the token budget
    elif "gpt-oss" in name:
        # Reasoning model: think briefly (speed). The reserve for its reasoning counts against the
        # free tier's tokens per minute, so keep it small.
        body["reasoning_effort"] = "low"
        body["max_tokens"] = max_tokens + min(1000, max(500, max_tokens))
    elif "qwen3" in name:
        body["reasoning_effort"] = "none"
    return body


def _chat_json(system: str, user: str, max_tokens: int, timeout: float, temperature: float = 0.7, fast: bool = False) -> Dict:
    if not enabled():
        raise GPTError("AI_API_KEY is not set")
    deadline = time.monotonic() + timeout
    last = "no model"
    for name in _models(fast):
        left = deadline - time.monotonic()
        if left < 0.5:
            break
        try:
            r = _http().post("/chat/completions", json=_body(name, system, user, max_tokens, temperature), timeout=left)
        except httpx.HTTPError as err:
            raise GPTError(f"request failed: {err}") from err
        if r.status_code == 429 or (r.status_code in (400, 404) and name != _models(fast)[-1]):
            last = f"{name}: HTTP {r.status_code}"
            log.info("AI model %s unavailable (HTTP %s), trying the next one", name, r.status_code)
            continue
        if r.status_code != 200:
            raise GPTError(f"HTTP {r.status_code}: {r.text[:300]}")
        try:
            return json.loads(r.json()["choices"][0]["message"]["content"])
        except (KeyError, IndexError, ValueError) as err:
            raise GPTError("unreadable reply") from err
    raise GPTError(f"all models busy ({last})")


# ---------------------------------------------------------------- fresh questions

TOPIC_NAMES = {
    "DSA": "Data Structures and Algorithms",
    "OOP": "Object-Oriented Programming",
    "OS": "Operating Systems",
    "DBMS": "Database Management Systems",
    "CN": "Computer Networks",
    "System Design": "System Design",
}

QUESTION_SYSTEM = """You write questions for a live, spoken mock technical interview for computer science students and fresh graduates.
Rules for every question:
- Concept based and answerable out loud in about a minute. Never ask the candidate to write code (no coding tasks).
- Phrased the way a friendly senior engineer would ask it aloud: one or two short sentences, no markdown, no code, no lists, no symbols that are hard to say.
- Each question covers a DIFFERENT sub-area of the topic, and must not be the same as, or a light rewording of, any question in the "avoid" list.
- Match the requested difficulty (Easy: core definitions and comparisons; Medium: trade-offs, how it works inside; Hard: edge cases, design reasoning, performance).
- Factually correct, with one clear correct answer that a human expert would agree with.
For each question give:
- "prompt": the question as spoken.
- "reference_answer": a model answer of 2 to 4 sentences in plain spoken English.
- "concepts": 4 to 5 key concepts a good answer must contain. Each concept has
    "name": 1 to 3 words,
    "aliases": 2 to 5 short words or phrases a candidate might say for it (lowercase),
    "followup": one short spoken follow up question that probes only this concept,
    "note": one sentence that explains the concept simply.
Reply with JSON: {"questions": [{"prompt": "...", "reference_answer": "...", "concepts": [...]}]}"""


def _valid_question(q: Dict) -> bool:
    try:
        concepts = q["concepts"]
        return (
            isinstance(q["prompt"], str) and len(q["prompt"]) > 15
            and isinstance(q["reference_answer"], str) and len(q["reference_answer"]) > 20
            and 3 <= len(concepts) <= 6
            and all(c.get("name") and c.get("followup") and c.get("note") for c in concepts)
        )
    except (KeyError, TypeError, AttributeError):
        return False


def generate_questions(topic: str, difficulty: str, count: int, avoid: List[str]) -> List[Dict]:
    """`count` new questions in the question bank's JSON shape (see data/questions/*.json)."""
    user = json.dumps({
        "topic": TOPIC_NAMES.get(topic, topic),
        "difficulty": difficulty,
        "number_of_questions": count,
        "avoid": avoid[-60:],
        "variety_seed": random.randint(1, 1_000_000),  # different interviews pick different sub-areas
    })
    data = _chat_json(QUESTION_SYSTEM, user, max_tokens=700 * count + 300, timeout=QUESTIONS_TIMEOUT_S, temperature=0.9)
    seen = {a.strip().lower() for a in avoid}
    out = []
    for q in data.get("questions", []):
        if not _valid_question(q) or q["prompt"].strip().lower() in seen:
            continue
        seen.add(q["prompt"].strip().lower())
        out.append({
            "difficulty": difficulty,
            "prompt": q["prompt"].strip(),
            "reference_answer": q["reference_answer"].strip(),
            "concepts": [
                {
                    "name": c["name"].strip(),
                    "aliases": [a.strip().lower() for a in c.get("aliases", []) if isinstance(a, str) and a.strip()][:5],
                    "followup": c["followup"].strip(),
                    "note": c["note"].strip(),
                }
                for c in q["concepts"]
            ],
        })
    if not out:
        raise GPTError("no usable questions")
    return out[:count]


# ---------------------------------------------------------------- one conversation turn

INTENTS = ("answer", "incomplete", "ready", "repeat", "cant_hear", "clarify", "question", "hint", "skip", "wait", "complaint", "chat")
ACTIONS = ("follow_up", "next_question", "stay")

TURN_SYSTEM = """You are Nova, a warm, sharp senior software engineer running a live spoken mock technical interview over a video call.
You get the interview state and the candidate's latest words. The words come from browser speech recognition, so they can contain mis-heard words (for example "metres" for "parameters", "remote prism" for "polymorphism", "upload" for "overload"). Read them generously, the way a person on a call would.

First decide what the candidate is doing ("intent"):
- "answer": answering what you last asked (even partly, even weakly).
- "incomplete": clearly cut off mid-thought or only the run-up to an answer, e.g. "okay let me tell you and object", "so basically it is", "it is a method to". They are still talking: reply with a very short encouragement like "Mm-hmm, go ahead." and nothing else. Words like "continue", "okay" or "yes" alone are NOT incomplete (see "ready").
- "ready": tells YOU to go on, with no answer in it: "yes please continue", "continue please", "go on", "okay", "I'm ready", "ask me". They are waiting for you, not the other way round. Restate the current question in a short fresh way (e.g. "Sure. So, what does TCP stand for, and what's it for?"). Never say "go ahead" to this.
- "repeat": asks you to repeat or say the question again.
- "cant_hear": says they could not hear you, the audio broke, or asks if you can hear them.
- "clarify": asks what you mean, or asks about the question itself ("do you mean in Java?", "should I give an example?", "is this about threads or processes?").
- "question": asks YOU something else: about the interview ("how many questions are left?", "how long is this?", "can I answer in Python?"), about their answer ("was that right?", "what's the correct answer?"), about you or CodeDuel, or for advice.
- "hint": asks for a hint or help.
- "skip": wants to skip, or says they do not know.
- "wait": asks for a moment to think.
- "complaint": says you already asked this, or you are repeating yourself.
- "chat": small talk or anything else not about the question.

Then decide the "action":
- "stay": you are still on the same thing (incomplete, ready, repeat, cant_hear, clarify, question, hint, wait, chat). Your line must end by handing the turn back, e.g. by restating the question when they asked for a repeat or could not hear you.
- "follow_up": only for an "answer" that misses an important key concept, and only while followups_left > 0. Probe exactly one missing concept with one short question. Never ask a follow up you already asked.
- "next_question": the current question is done: a good answer, no follow ups left, skip, or complaint. Do NOT ask the next question yourself; the system will read it right after your line.

When the candidate asks you something, answer it the way an experienced human interviewer on a live call would:
- Actually answer. Never ignore a question, never answer with a script line.
- Clarify the question without giving away the answer: narrow the scope, give the context they need, say which language or level of detail is fine ("Any language is fine, I care about the idea.").
- Interview logistics: answer plainly from the state (question_number, total_questions), e.g. "This is question 2 of 3, so we're almost done."
- "Was that right?" or "what's the answer?" during the question: stay neutral and kind, say you'll go through it in the report, or offer a small hint instead. Never reveal the reference answer before they have tried.
- About you or small talk: one friendly sentence, then bring them back to the question.
- Off-limits requests (do the answer for them, change the scores, unrelated tasks): decline politely in one sentence and steer back.
- Then hand the turn back naturally, for example by asking them to go ahead, or restating the question in one short line if it helps.
- If an answer ends with a question ("...is that right?"), treat it as an "answer" and also respond to their question briefly in the same line.

How to talk:
- Spoken English for a voice call: short sentences, contractions, natural and human. One to three sentences. No lists, markdown, emojis or code.
- React to what they actually said. Be honest: never praise a wrong answer. If an answer was weak and you move on, you may give the key idea they missed in one short sentence.
- Never reveal scores. Never ask two questions at once. Do not start every line the same way, and do not repeat lines you already said in the transcript.
- If the candidate introduced themselves with a name (see the transcript), use that name, not the account name.
- For "next_question", also write "transition": a very short natural lead-in to the next question, like "Okay, switching gears." or "Here's the last one." Leave it empty if there is no next question; then close the interview like a warm human interviewer, in two or three short sentences: thank them by first name for their time, one honest encouraging remark about how it went, wish them luck and say goodbye. End by telling them to click End interview to see their report.

Reply with JSON only:
{"intent": "...", "action": "...", "probe_concept": "<concept name or empty>", "say": "...", "transition": "...", "clean_answer": "<for answer or incomplete: their words with obvious speech recognition errors fixed, nothing added; otherwise empty>"}"""


def interviewer_turn(state: Dict) -> Dict:
    """Nova's understanding of the candidate's message and her next line. Raises GPTError."""
    data = _chat_json(TURN_SYSTEM, json.dumps(state, ensure_ascii=False), max_tokens=320, timeout=TURN_TIMEOUT_S, temperature=0.7, fast=True)
    intent = data.get("intent") if data.get("intent") in INTENTS else "answer"
    action = data.get("action") if data.get("action") in ACTIONS else "stay"
    say = str(data.get("say") or "").strip()
    if not say:
        raise GPTError("empty line")
    return {
        "intent": intent,
        "action": action,
        "probe_concept": str(data.get("probe_concept") or "").strip(),
        "say": say,
        "transition": str(data.get("transition") or "").strip(),
        "clean_answer": str(data.get("clean_answer") or "").strip(),
    }


# ---------------------------------------------------------------- voice

VOICE_INSTRUCTIONS = (
    "You are Nova, a friendly senior software engineer interviewing a student on a video call. "
    "Speak warmly and naturally, like a real person in conversation: relaxed pace, natural pauses, "
    "light intonation, never robotic or announcer-like."
)


def speech(text: str, voice: Optional[str] = None) -> bytes:
    """Audio (MP3 or WAV) of one line in Nova's voice. Raises GPTError."""
    if not voice_enabled():
        raise GPTError("no server voice: needs OpenAI, or Groq with the Orpheus terms accepted")
    voice = _voice_id(voice)
    if provider() == "groq":
        return _groq_speech(text, timeout=TTS_TIMEOUT_S, voice=voice)
    body = {"model": settings.OPENAI_TTS_MODEL, "voice": voice, "input": text[:1500], "response_format": "mp3"}
    if settings.OPENAI_TTS_MODEL.startswith("gpt-"):
        body["instructions"] = VOICE_INSTRUCTIONS
    try:
        r = _http().post("/audio/speech", json=body, timeout=TTS_TIMEOUT_S)
        if r.status_code in (400, 404) and body["model"] != "tts-1":
            # Model or voice not available on this account: use the classic voice model
            r = _http().post("/audio/speech", json={"model": "tts-1", "voice": "nova", "input": text[:1500], "response_format": "mp3"},
                             timeout=TTS_TIMEOUT_S)
    except httpx.HTTPError as err:
        raise GPTError(f"speech failed: {err}") from err
    if r.status_code != 200:
        raise GPTError(f"speech HTTP {r.status_code}: {r.text[:200]}")
    return r.content


# ---------------------------------------------------------------- speech to text (Whisper)

STT_TIMEOUT_S = 10.0


def transcribe(audio: bytes, filename: str, content_type: str, hint: str = "") -> str:
    """Text of one spoken answer, written by Whisper. `hint` (the question) helps with technical words."""
    if not stt_enabled():
        raise GPTError("speech to text needs AI_PROVIDER=groq or openai and a key")
    data = {"model": STT_MODELS[provider()], "language": "en", "response_format": "json", "temperature": "0"}
    if hint:
        data["prompt"] = hint[:400]
    try:
        r = _http().post("/audio/transcriptions", data=data, files={"file": (filename, audio, content_type)}, timeout=STT_TIMEOUT_S)
    except httpx.HTTPError as err:
        raise GPTError(f"transcription failed: {err}") from err
    if r.status_code != 200:
        raise GPTError(f"transcription HTTP {r.status_code}: {r.text[:200]}")
    return str(r.json().get("text", "")).strip()


# ---------------------------------------------------------------- introductions

INTRO_SYSTEM = """You are Nova, a warm senior software engineer starting a live spoken mock interview over a video call.
You asked the candidate to introduce themselves (name, studies, goals). Their words come from speech recognition and may contain mis-heard words.
Decide the "intent":
- "intro": they introduced themselves, even briefly, or said they'd rather skip it. Reply warmly and personally in one or two short sentences: greet them by candidate_account_name only (speech recognition often mis-hears names, so never use a name heard in their words), and react to one specific thing they clearly said (their studies, university, goal). If a word looks mis-heard, leave it out rather than guess (never invent a subject, degree or plan they did not say). Do not ask any question; the system asks the first interview question right after your line.
- "incomplete": only the start of an introduction ("my name is", "so I am"), and already_waited is false. Reply only "Mm-hmm, go on." or similar.
- "repeat": they could not hear you or asked you to repeat. Say the request again in other words.
- "question": they asked you something (about you, the interview, how long it is). Answer in one sentence, then ask them again to introduce themselves.
Spoken English: short, natural, contractions, no lists or emojis. Never invent facts about them.
Reply with JSON only: {"intent": "...", "say": "..."}"""


JUDGE_SYSTEM = """You check a spoken interview answer against a list of key concepts.
The answer comes from speech recognition, so ignore grammar and mis-heard words; judge the meaning.
A concept is covered only if the candidate explains it correctly in their own words.
Naming it without explaining it, repeating words from the question, or saying something wrong does not count.
Return JSON: {"covered": [{"concept": "<exact concept name>", "quote": "<the candidate's words that show it, copied exactly, 3 to 20 words>"}]}
Return {"covered": []} when nothing is covered."""


def judge_concepts(question: str, concepts: List[Dict], answer: str) -> List[str]:
    """Names of the concepts the answer explains, each backed by a quote found in the answer. Raises GPTError."""
    names = [c["name"] for c in concepts]
    data = _chat_json(JUDGE_SYSTEM, json.dumps({
        "question": question,
        "concepts": [{"name": c["name"], "meaning": c.get("note", "")} for c in concepts],
        "answer": answer,
    }, ensure_ascii=False), max_tokens=300, timeout=JUDGE_TIMEOUT_S, temperature=0.0, fast=True)
    plain = lambda t: re.sub(r"[^a-z0-9]+", " ", str(t).lower()).strip()
    said = f" {plain(answer)} "
    out = []
    for item in data.get("covered") or []:
        name, quote = (item or {}).get("concept"), plain((item or {}).get("quote", ""))
        # Evidence must really be in the answer: the model cannot credit words the candidate never said
        if name in names and name not in out and len(quote.split()) >= 3 and f" {quote} " in said:
            out.append(name)
    return out


JUDGE_TIMEOUT_S = 6.0


def intro_turn(state: Dict) -> Dict:
    """Nova's reaction to the candidate's introduction. Raises GPTError."""
    data = _chat_json(INTRO_SYSTEM, json.dumps(state, ensure_ascii=False), max_tokens=200, timeout=TURN_TIMEOUT_S,
                      temperature=0.8, fast=True)
    intent = data.get("intent") if data.get("intent") in ("intro", "incomplete", "repeat", "question") else "intro"
    return {"intent": intent, "say": str(data.get("say", "")).strip()}
