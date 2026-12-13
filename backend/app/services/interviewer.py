"""
Nova, the AI interviewer.

Nova runs the conversation like a real interviewer:
  greets the candidate, asks each question, listens, reacts to the answer,
  asks up to two follow ups on missed concepts, gives hints, repeats a
  question on request, and closes the interview.

With an OpenAI key (services/gpt.py), GPT-4o understands each message (an answer,
half an answer, "I can't hear you", "repeat that"...) and writes Nova's next line.
Without a key, or when GPT-4o fails or is slow (SRS FR4.10), the offline flow below
is used: every follow up, hint and short explanation is RETRIEVED from the RAG
knowledge base (services/rag.py), and small talk comes from a phrase bank with
many variants per line (services/phrases.py), never repeated in one interview.
Scores always come from the local evaluator, never from GPT.
"""

import logging
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Dict, List

from sqlalchemy.orm import Session

from app.models.evaluation import AnswerEvaluation
from app.models.interview import InterviewSession
from app.models.question import Question
from app.models.user import User
from app.services import gpt, phrases, evaluator, rag
from app.services.integrity import answer_check, service as integrity

log = logging.getLogger("nova")

INTERVIEWER = {"name": "Nova", "role": "Senior Software Engineer"}
MAX_FOLLOWUPS = 2

INTENTS = {
    "complaint": r"\b(same question|asked (that|this|it) (already|before)|already asked|already answered|you(?:'re| are)? repeating|asking (the same|again)|ask(?:ed)? (?:the same|it) again)\b",
    "wait": r"^(?:(?:um+|uh+|hmm+|ok(?:ay)?|so|sorry)[ ,.]*)*(?:let me think|give me a (?:second|sec|moment|minute)|one (?:second|sec|moment|minute)|hold on|wait|just a (?:second|sec|moment)|let me see)\W*$",
    "ready": r"^(?:(?:yes|yeah|ok(?:ay)?|sure|please|nova)[ ,.]*)*(?:continue|go on|carry on|i'?m ready|ready|ask (?:me )?(?:the )?question)(?:[ ,.]*(?:please|nova))*\W*$",
    "repeat": r"\b(repeat|say (that|it) again|again please|pardon|didn'?t (get|hear|catch)|come again|can'?t hear|cannot hear|couldn'?t hear|could not hear|what was the question|what'?s the question|louder|didn'?t understand|what do you mean)\b",
    "hint": r"\b(hint|clue|help me|give me a tip)\b",
    # A question for Nova ("how many questions are left?", "can I answer in Java?"), not an answer
    "question": r"^(?:(?:ok(?:ay)?|so|sorry|um+|uh+|and|nova)[ ,]+)*(?:can i|could i|may i|should i|do i|is it ok(?:ay)?|how many|how long|which language|what language|was (?:that|my)|is (?:that|this) (?:right|correct)|are you|who are you|what(?:'s| is) your)\b[^.]*\?\s*$",
    "skip": r"\b(skip|pass|next question|no idea|i don'?t know|not sure|dont know|i have no clue)\b",
}


# ---------------------------------------------------------------- helpers

def _answer_question(session: InterviewSession, questions: List[Question], message: str) -> str:
    """What a human interviewer would say to the candidate's own question (prepared flow)."""
    text = message.lower()
    n, total = min(session.current_index + 1, len(questions)), len(questions)
    if re.search(r"how many|how long|left", text):
        left = total - n
        more = "this is the last one" if left == 0 else f"{left} more after this one"
        return f"This is question {n} of {total}, so {more}. Go ahead whenever you're ready."
    if re.search(r"language|java|python|c\+\+|example", text):
        return "Sure, any language or a quick example is fine. I care about the idea. Go ahead."
    if re.search(r"right|correct|was (?:that|my)", text):
        return "I'll go through it with you in the report, so don't worry about it now. Let's keep going."
    if re.search(r"are you|your name|who are you", text):
        return "I'm Nova, one of the engineers here. Happy to chat after, but let's stay on the question for now."
    return "Good question. Answer it the way you understand it, and I'll guide you if needed."

def _questions(db: Session, session: InterviewSession) -> List[Question]:
    rows = db.query(Question).filter(Question.id.in_(session.question_ids)).all()
    by_id = {q.id: q for q in rows}
    return [by_id[i] for i in session.question_ids if i in by_id]


def _p(session: InterviewSession, key: str, **fmt) -> str:
    """A fresh variant of one of Nova's lines (never repeated within an interview while others remain)."""
    if getattr(session, "_nova_used", None) is None:
        session._nova_used = phrases.used_tags(session.transcript)
    text, tag = phrases.pick(key, session._nova_used, **fmt)
    session._nova_used.append(tag)
    session._nova_pending = [*getattr(session, "_nova_pending", []), tag]
    return text


def _say(session: InterviewSession, out: List[Dict], speaker: str, text: str, kind: str, concept: str = None) -> None:
    msg = {"speaker": speaker, "text": text, "kind": kind}
    if concept:
        msg["concept"] = concept
    if speaker == "AI" and getattr(session, "_nova_pending", None):
        msg["t"] = session._nova_pending  # which variants were used, so they are not repeated
        session._nova_pending = []
    out.append(msg)
    session.transcript = [*(session.transcript or []), msg]  # reassign so SQLAlchemy saves the JSON


def _intent(message: str) -> str:
    text = message.lower().strip()
    if len(text.split()) > 12:
        return "answer"  # long messages are answers even if they contain "not sure"
    for name, pattern in INTENTS.items():
        if re.search(pattern, text):
            return name
    return "answer"


def _current_prompt(session: InterviewSession, q: Question) -> str:
    """The follow up Nova is waiting on, or the main question."""
    if session.followup_count > 0:
        for m in reversed(session.transcript or []):
            if m["kind"] in ("followup", "verify"):
                return m["text"]
    return q.prompt


def _pending_verification(session: InterviewSession) -> Dict:
    """The verification question Nova is waiting on, if the last thing she asked was one."""
    if session.followup_count == 0:
        return {}
    for m in reversed(session.transcript or []):
        if m["kind"] in ("followup", "question"):
            return {}
        if m["kind"] == "verify":
            return m
    return {}


def _first_quality(db: Session, session: InterviewSession, q: Question) -> float:
    main = db.query(AnswerEvaluation).filter_by(session_id=session.id, question_id=q.id, is_followup=False).first()
    return 0.6 * main.concept_score + 0.4 * main.similarity_score if main else 0.0


def _verify_result(db: Session, session: InterviewSession, q: Question, verify: Dict, answer: str, skipped: bool) -> None:
    """Answer integrity: log a weak explanation of a strong first answer for recruiter review (no marks)."""
    explanation = 0.0 if skipped else answer_check.explanation_score(q, verify.get("concept", ""), answer)
    found = answer_check.check(_first_quality(db, session, q), explanation, skipped)
    if found:
        integrity.record_event(
            db, session, "ANSWER_INCONSISTENCY",
            confidence=found["confidence"],
            evidence={"question_id": q.id, "concept": verify.get("concept", ""), **found["evidence"]},
        )


def _covered_so_far(db: Session, session: InterviewSession, question: Question) -> List[str]:
    rows = db.query(AnswerEvaluation).filter_by(session_id=session.id, question_id=question.id).all()
    covered = {c for r in rows for c in r.covered_concepts}
    return [c for c in question.concept_names if c in covered]


def _state(session: InterviewSession, questions: List[Question], mode: str, prompt: str = "") -> Dict:
    i = min(session.current_index, len(questions) - 1)
    return {
        "mode": mode,  # answering | followup | done
        "question_index": i,
        "total": len(questions),
        "question_id": questions[i].id if questions else None,
        "prompt": prompt,
    }


def _ask_question(session: InterviewSession, questions: List[Question], out: List[Dict], first: bool = False) -> Dict:
    q = questions[session.current_index]
    number = session.current_index + 1
    if first:
        lead = _p(session, "first_lead")
    elif number == len(questions):
        lead = _p(session, "last_lead")
    else:
        lead = _p(session, "next_lead", number=number, ordinal=phrases.ordinal(number))
    _say(session, out, "AI", f"{lead} {q.prompt}", "question")
    return _state(session, questions, "answering", q.prompt)


def _next_or_finish(session: InterviewSession, questions: List[Question], out: List[Dict], user: User, reaction: str = "") -> Dict:
    """Nova's reaction and the next question (or the closing), as a person would say it: two turns, not four."""
    session.current_index += 1
    session.followup_count = 0
    if session.current_index >= len(questions):
        session.current_index = len(questions)
        first = user.full_name.split()[0]
        closing = f"{_p(session, 'closing', name=first)} {_p(session, 'goodbye')} {_p(session, 'closing_tail')}"
        _say(session, out, "AI", f"{reaction} {closing}".strip(), "closing")
        return _state(session, questions, "done")
    if reaction:
        _say(session, out, "AI", reaction, "ack")
    return _ask_question(session, questions, out)


def _in_intro(session: InterviewSession) -> bool:
    """Nova asked the candidate to introduce themselves and no question has been asked yet."""
    transcript = session.transcript or []
    return any(m["kind"] == "intro" for m in transcript) and not any(m["kind"] == "question" for m in transcript)


def _intro_reply(db: Session, session: InterviewSession, user: User, message: str, questions: List[Question]) -> Dict:
    """The candidate's introduction: react to it like a person, then the first question. Never scored."""
    out: List[Dict] = []
    first_name = user.full_name.split()[0]
    full = f"{session.pending_answer} {message}".strip() if session.pending_answer else message
    ask = next((m["text"] for m in reversed(session.transcript or []) if m["kind"] == "intro"), _p(session, "ask_intro"))
    _say(session, out, "You", message, "intro_answer")
    turn = None
    if gpt.enabled():
        try:
            turn = gpt.intro_turn({"candidate_account_name": first_name, "topic": session.topic, "your_question": ask,
                                   "candidate_says": full, "already_waited": bool(session.pending_answer)})
        except gpt.GPTError as err:
            log.warning("AI intro reply unavailable, using the prepared line: %s", err)
    if turn is None:
        intent = "repeat" if re.search(INTENTS["repeat"], full.lower()) else "intro"
        turn = {"intent": intent, "say": _p(session, "intro_thanks", name=first_name) if intent == "intro" else ""}

    if CANT_HEAR.search(full) or re.search(INTENTS["repeat"], full.lower()):
        # "I can't hear you", "why did you stop?": never "go on", say sorry and ask again
        session.pending_answer = None
        opener = "Yes, I can hear you." if re.search(r"can you hear me|are you there|^\W*hello", full, re.I) else "Sorry about that."
        _say(session, out, "AI", f"{opener} {ask}", "reply")
        db.commit()
        return {"messages": out, "state": _state(session, questions, "answering", ask), "evaluation": None}

    if turn["intent"] == "incomplete" and not session.pending_answer:
        session.pending_answer = full
        _say(session, out, "AI", turn["say"] or "Mm-hmm, go on.", "ack")
        db.commit()
        return {"messages": out, "state": _state(session, questions, "answering", ask), "evaluation": None}
    if turn["intent"] in ("repeat", "question"):
        _say(session, out, "AI", turn["say"] or f"Sure. {ask}", "reply")
        db.commit()
        return {"messages": out, "state": _state(session, questions, "answering", ask), "evaluation": None}

    session.pending_answer = None
    _say(session, out, "AI", turn["say"] or _p(session, "intro_thanks", name=first_name), "ack")
    state = _ask_question(session, questions, out, first=True)
    db.commit()
    return {"messages": out, "state": state, "evaluation": None}


# ---------------------------------------------------------------- public API

def start(db: Session, session: InterviewSession, user: User) -> Dict:
    """Greeting and first question, or a 'welcome back' if the page was reloaded."""
    questions = _questions(db, session)
    out: List[Dict] = []
    first_name = user.full_name.split()[0]

    if session.status == "in_progress" and session.transcript:
        if session.current_index >= len(questions):
            return {"messages": session.transcript, "state": _state(session, questions, "done")}
        q = questions[session.current_index]
        back = _p(session, "welcome_back", name=first_name, number=session.current_index + 1)
        _say(session, out, "AI", f"{back} {q.prompt}", "question")
        db.commit()
        return {"messages": session.transcript, "state": _state(session, questions, "answering", q.prompt)}

    session.status = "in_progress"
    session.current_index = 0
    session.followup_count = 0
    session.transcript = []
    hello = _p(session, "greeting", name=first_name, nova=INTERVIEWER["name"], role=INTERVIEWER["role"].lower())
    intro = _p(session, "intro_one" if len(questions) == 1 else "intro", count=len(questions), qword="questions",
               topic=session.topic, level=session.difficulty.lower())
    _say(session, out, "AI", f"{hello} {intro}", "greeting")
    # Like a real interview: first get to know the candidate, then the questions
    ask = _p(session, "ask_intro")
    _say(session, out, "AI", ask, "intro")
    db.commit()
    return {"messages": out, "state": _state(session, questions, "answering", ask)}


def reply(db: Session, session: InterviewSession, user: User, message: str) -> Dict:
    """React to one candidate message and decide what Nova says next."""
    questions = _questions(db, session)
    out: List[Dict] = []

    if session.current_index >= len(questions):
        _say(session, out, "AI", "We're all done. Click End interview to see your report.", "closing")
        db.commit()
        return {"messages": out, "state": _state(session, questions, "done"), "evaluation": None}

    if _in_intro(session):
        return _intro_reply(db, session, user, message, questions)

    if gpt.enabled():
        try:
            return _gpt_reply(db, session, user, message, questions)
        except gpt.GPTError as err:
            db.rollback()
            log.warning("GPT-4o reply unavailable, using the RAG interviewer: %s", err)

    q = questions[session.current_index]
    in_followup = session.followup_count > 0
    mode = "followup" if in_followup else "answering"
    if session.pending_answer:
        message = f"{session.pending_answer} {message}"
        session.pending_answer = None
    _say(session, out, "You", message, "answer")
    intent = _intent(message)

    # --- "Let me think": give the candidate time, like a person would
    if intent == "wait":
        _say(session, out, "AI", _p(session, "wait"), "ack")
        db.commit()
        return {"messages": out, "state": _state(session, questions, mode, _current_prompt(session, q)), "evaluation": None}

    # --- "You asked that already": own the mistake and move on, like a person would
    if intent == "complaint":
        state = _next_or_finish(session, questions, out, user, reaction=_p(session, "apology"))
        db.commit()
        return {"messages": out, "state": state, "evaluation": None}

    # --- Repeat the current question
    if intent in ("repeat", "ready"):
        last_prompt = _current_prompt(session, q)
        _say(session, out, "AI", f"{_p(session, 'repeat')} {last_prompt}", "repeat")
        db.commit()
        return {"messages": out, "state": _state(session, questions, mode, last_prompt), "evaluation": None}

    # --- A question for Nova: answer it briefly and hand the turn back
    if intent == "question":
        _say(session, out, "AI", _answer_question(session, questions, message), "reply")
        db.commit()
        return {"messages": out, "state": _state(session, questions, mode, _current_prompt(session, q)), "evaluation": None}

    missing = [c for c in q.concept_names if c not in _covered_so_far(db, session, q)]

    # --- Hint: retrieve the knowledge note closest to the question for a missing concept
    if intent == "hint":
        hits = rag.retrieve(q.prompt, q.topic, "followup", concepts=missing, k=1)
        concept = hits[0]["concept"] if hits else q.concept_names[0]
        _say(session, out, "AI", _p(session, "hint", concept=concept), "hint")
        db.commit()
        return {"messages": out, "state": _state(session, questions, mode, _current_prompt(session, q)), "evaluation": None}

    # --- Skip or "I don't know": explain briefly from the knowledge base and move on
    if intent == "skip":
        if not in_followup:
            _save(db, session, q, message, is_followup=False, scores=None)
        verify = _pending_verification(session)
        if verify:
            _verify_result(db, session, q, verify, message, skipped=True)
        notes = rag.retrieve(_current_prompt(session, q), q.topic, "note", concepts=missing, k=1)
        teach = f" {_p(session, 'teach', note=notes[0]['text'])}" if notes else ""
        comfort = _p(session, "skip_comfort")
        state = _next_or_finish(session, questions, out, user, reaction=f"{comfort}{teach}")
        db.commit()
        return {"messages": out, "state": state, "evaluation": None}

    # --- A real answer: evaluate it with the RAG evaluator
    verify = _pending_verification(session)
    scores = evaluator.evaluate(q, message)
    _save(db, session, q, message, is_followup=in_followup, scores=scores)

    if verify:
        # Answer to the verification question: check it, react neutrally, move on
        _verify_result(db, session, q, verify, message, skipped=False)
        state = _next_or_finish(session, questions, out, user, reaction=_p(session, "verify_ack"))
        db.commit()
        return {"messages": out, "state": state, "evaluation": scores}
    covered_now = _covered_so_far(db, session, q)
    still_missing = [c for c in q.concept_names if c not in covered_now]
    quality = 0.6 * scores["concept_score"] + 0.4 * scores["similarity_score"]

    first_name = user.full_name.split()[0]
    level = "praise" if quality >= 70 else "partial" if quality >= 40 else "weak"
    # The phrase bank gives variety instantly; rewording with the local model added about a second per reply
    ack = _p(session, level, name=first_name)
    if level == "praise" and scores["covered_concepts"]:
        ack += " " + _p(session, "praise_detail", concepts=_join(scores["covered_concepts"][:2]))

    # Ask a follow up on a missed concept (retrieved from the knowledge base), never one already asked
    if still_missing and session.followup_count < MAX_FOLLOWUPS:
        query = f"{q.prompt} {message}"
        asked = {m["text"] for m in session.transcript or [] if m["kind"] in ("followup", "verify")}
        hits = rag.retrieve(query, q.topic, "followup", concepts=still_missing, k=len(q.concept_names) + 4)
        fresh = [h for h in hits if h["text"] not in asked and h["concept"] in still_missing]
        hit = next((h for h in fresh if h["question_id"] == q.id), fresh[0] if fresh else None)
        if hit:
            session.followup_count += 1
            weak = hit["concept"]
            # Reaction and the concept that was missing in one natural turn, then the follow up
            _say(session, out, "AI", f"{ack} {_p(session, 'weak_bridge', concept=weak)}", "weak_concept", concept=weak)
            _say(session, out, "AI", hit["text"], "followup", concept=weak)
            db.commit()
            return {"messages": out, "state": _state(session, questions, "followup", hit["text"]), "evaluation": scores}

    # Very strong first answer: one verification question about a concept they covered
    if not in_followup and not still_missing and quality >= answer_check.VERIFY_MIN_QUALITY:
        hit = answer_check.verification_question(q, scores["covered_concepts"])
        if hit:
            session.followup_count = MAX_FOLLOWUPS  # no further follow ups on this question
            _say(session, out, "AI", ack, "ack")
            _say(session, out, "AI", f"{_p(session, 'verify', concept=hit['concept'])} {hit['text']}", "verify", concept=hit["concept"])
            db.commit()
            return {"messages": out, "state": _state(session, questions, "followup", hit["text"]), "evaluation": scores}

    if level == "weak":
        # Moving on: a "let me push on that" line would promise a follow up that never comes
        ack = _p(session, "weak_move_on")
        if still_missing:
            notes = rag.retrieve(_current_prompt(session, q), q.topic, "note", concepts=still_missing[:1], k=1)
            if notes:
                ack += " " + _p(session, "teach", note=notes[0]["text"])
    state = _next_or_finish(session, questions, out, user, reaction=ack)
    db.commit()
    return {"messages": out, "state": state, "evaluation": scores}


_JUDGES = ThreadPoolExecutor(max_workers=4)

MOVE_ON = re.compile(
    r"\b(move on|moving on|next question|skip( it| this| that)?|let'?s go next|go to the next|final question|last question|pass on this)\b", re.I
)
CANT_HEAR = re.compile(r"\b(can you hear me|are you there|hello\??$|you stopped|why did you stop|stopped (while )?speaking|you cut off)\b", re.I)
WRAP_UP = re.compile(r"\b(that'?s a wrap|wrap(s)? (it )?up|that'?s all (the|my) questions|no more questions|that covers it|we'?re done|final question|last question)\b", re.I)
NEXT_TALK = re.compile(r"\b(let'?s move on|moving on|move right along|next question|let'?s jump|switch gears|on to the next)\b", re.I)


def _strip_questions(text: str) -> str:
    """Drop sentences that ask something: only the interview plan decides what Nova asks."""
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    return " ".join(p for p in parts if not p.rstrip().endswith("?")).strip()


def _gpt_reply(db: Session, session: InterviewSession, user: User, message: str, questions: List[Question]) -> Dict:
    """One turn with GPT-4o as the interviewer. Raises GPTError before changing anything."""
    q = questions[session.current_index]
    in_followup = session.followup_count > 0
    verify = _pending_verification(session)
    full = f"{session.pending_answer} {message}".strip() if session.pending_answer else message
    first_name = user.full_name.split()[0]
    transcript = session.transcript or []
    asked_followups = [m["text"] for m in transcript if m["kind"] in ("followup", "verify")]
    followups_left = 0 if verify else max(0, MAX_FOLLOWUPS - session.followup_count)
    has_next = session.current_index + 1 < len(questions)

    # Judge the answer's concepts alongside Nova's reply, so it adds no waiting time
    judge = None
    if not verify and len(full.split()) >= 5:
        judge = _JUDGES.submit(gpt.judge_concepts, q.prompt, q.concepts, full)

    turn = gpt.interviewer_turn({
        "candidate_first_name": first_name,
        "topic": session.topic,
        "level": session.difficulty,
        "question_number": session.current_index + 1,
        "total_questions": len(questions),
        "current_question": q.prompt,
        "what_you_last_asked": _current_prompt(session, q),
        "reference_answer": q.reference_answer,
        "key_concepts": [{"name": c["name"], "note": c["note"]} for c in q.concepts],
        "concepts_covered_so_far": _covered_so_far(db, session, q),
        "followups_left": followups_left,
        "followups_already_asked": asked_followups,
        "last_question_was_a_verification": bool(verify),
        "has_next_question": has_next,
        "recent_transcript": [f"{'Nova' if m['speaker'] == 'AI' else 'Candidate'}: {m['text']}" for m in transcript[-12:]],
        "candidate_says": full,
    })

    out: List[Dict] = []
    intent, action = turn["intent"], turn["action"]

    # The plan, not the model, decides where the interview goes. Keep Nova's words and the
    # question order in step, so she never says "let's move on" and then stays, never asks a
    # question that is not on the list, and never says "that's a wrap" with questions left.
    if intent != "answer" and MOVE_ON.search(full):
        intent, action = "skip", "next_question"            # "can we move on to the next one?"
    elif intent not in ("answer", "skip") and CANT_HEAR.search(full):
        intent, action = "cant_hear", "stay"                # "hello, can you hear me?"
    if action == "stay" and intent != "answer" and NEXT_TALK.search(turn["say"]):
        if intent == "hint":
            intent, action = "skip", "next_question"        # she explained it and said "let's move on"
        else:
            turn["say"] = NEXT_TALK.split(turn["say"])[0].strip(" ,.") + "."
    if has_next and WRAP_UP.search(turn["say"]):
        turn["say"] = _strip_questions(WRAP_UP.split(turn["say"])[0]).strip(" ,.") or "Okay."
        if not turn["say"].endswith((".", "!")):
            turn["say"] += "."

    _say(session, out, "You", message, "answer")
    scores = None

    if intent == "incomplete" and not session.pending_answer:
        # Still talking: keep the first part and let them finish, like a person would
        session.pending_answer = full
        _say(session, out, "AI", turn["say"], "ack")
        db.commit()
        mode = "followup" if in_followup else "answering"
        return {"messages": out, "state": _state(session, questions, mode, _current_prompt(session, q)), "evaluation": None}

    if intent in ("incomplete", "ready"):
        # "Continue please", or a second half-sentence in a row: they are waiting for Nova.
        # Never "go ahead" twice: hand them the question again, like a person would.
        if intent == "ready":
            session.pending_answer = None
        else:
            session.pending_answer = full
        prompt = _current_prompt(session, q)
        line = turn["say"] if intent == "ready" and turn["say"].strip() else f"Sure, here it is again. {prompt}"
        _say(session, out, "AI", line, "repeat")
        db.commit()
        mode = "followup" if in_followup else "answering"
        return {"messages": out, "state": _state(session, questions, mode, prompt), "evaluation": None}

    if intent == "answer":
        session.pending_answer = None
        answer = turn["clean_answer"] or full
        if verify:
            _verify_result(db, session, q, verify, answer, skipped=False)
            action = "next_question"
        else:
            judged = None
            if judge is not None:
                try:
                    judged = judge.result(timeout=gpt.JUDGE_TIMEOUT_S)
                except Exception as err:  # the local check still scores the answer
                    log.info("Concept judge unavailable: %s", err)
            scores = evaluator.evaluate(q, answer, judged)
            _save(db, session, q, full, is_followup=in_followup, scores=scores)
            if action == "stay":
                action = "follow_up" if followups_left else "next_question"
    elif intent == "skip":
        session.pending_answer = None
        if verify:
            _verify_result(db, session, q, verify, full, skipped=True)
        elif not in_followup:
            _save(db, session, q, full, is_followup=False, scores=None)
        action = "next_question"
    elif intent == "complaint":
        action = "next_question"
    else:
        action = "stay"  # repeat, can't hear, clarify, a question for Nova, hint, wait, small talk

    if action == "follow_up" and (intent != "answer" or followups_left == 0):
        action = "next_question"

    if action == "follow_up":
        session.followup_count += 1
        missing = [c for c in q.concept_names if c not in _covered_so_far(db, session, q)]
        concept = turn["probe_concept"] if turn["probe_concept"] in q.concept_names else (missing[0] if missing else None)
        _say(session, out, "AI", turn["say"], "followup", concept=concept)
        db.commit()
        return {"messages": out, "state": _state(session, questions, "followup", turn["say"]), "evaluation": scores}

    if action == "stay":
        kind = "repeat" if intent in ("repeat", "cant_hear") else "hint" if intent == "hint" else "reply" if intent in ("clarify", "question") else "ack"
        prompt = _current_prompt(session, q)
        if kind == "repeat":
            # Always the real question, word for word: never one the model makes up
            if re.search(r"can you hear me|are you there|^\W*hello", full, re.I):
                opener = "Yes, I can hear you."
            elif intent == "cant_hear":
                opener = "Sorry about that."
            else:
                opener = "Sure."
            line = f"{opener} Here it is again. {prompt}"
        else:
            # A hint or a reply may explain, but the only question Nova asks is the current one
            said = _strip_questions(turn["say"])
            line = f"{said} So, {prompt[0].lower()}{prompt[1:]}" if said else prompt
            if kind == "ack" and said:
                line = said
        _say(session, out, "AI", line, kind)
        db.commit()
        mode = "followup" if in_followup else "answering"
        return {"messages": out, "state": _state(session, questions, mode, _current_prompt(session, q)), "evaluation": scores}

    # Very strong first answer: one verification question about a concept they covered (integrity check)
    if scores and not in_followup:
        quality = 0.6 * scores["concept_score"] + 0.4 * scores["similarity_score"]
        if not scores["missing_concepts"] and quality >= answer_check.VERIFY_MIN_QUALITY:
            hit = answer_check.verification_question(q, scores["covered_concepts"])
            if hit:
                session.followup_count = MAX_FOLLOWUPS
                _say(session, out, "AI", turn["say"], "ack")
                _say(session, out, "AI", f"{_p(session, 'verify', concept=hit['concept'])} {hit['text']}", "verify", concept=hit["concept"])
                db.commit()
                return {"messages": out, "state": _state(session, questions, "followup", hit["text"]), "evaluation": scores}

    # Next question, or the closing
    session.current_index += 1
    session.followup_count = 0
    session.pending_answer = None
    if session.current_index >= len(questions):
        session.current_index = len(questions)
        closing = turn["say"] if not has_next else f"{turn['say']} {_p(session, 'closing', name=first_name)}"
        # Always end like a person: thanks, goodbye, and where the report is
        if not re.search(r"\bthank", closing, re.I):
            closing += " Thank you so much for your time today."
        if not re.search(r"goodbye|bye\b|take care|good luck|best of luck|all the best", closing, re.I):
            closing += f" {_p(session, 'goodbye')}"
        if "End interview" not in closing:
            closing += f" {_p(session, 'closing_tail')}"
        _say(session, out, "AI", closing, "closing")
        db.commit()
        return {"messages": out, "state": _state(session, questions, "done"), "evaluation": scores}
    _say(session, out, "AI", turn["say"], "ack")
    nq = questions[session.current_index]
    _say(session, out, "AI", f"{turn['transition']} {nq.prompt}".strip(), "question")
    db.commit()
    return {"messages": out, "state": _state(session, questions, "answering", nq.prompt), "evaluation": scores}


def _save(db: Session, session: InterviewSession, q: Question, answer: str, is_followup: bool, scores) -> None:
    scores = scores or {
        "concept_score": 0.0, "similarity_score": 0.0, "communication_score": 0.0,
        "covered_concepts": [], "missing_concepts": q.concept_names,
    }
    db.add(AnswerEvaluation(
        session_id=session.id,
        question_id=q.id,
        is_followup=is_followup,
        student_answer=answer,
        similarity_score=scores["similarity_score"],
        concept_score=scores["concept_score"],
        communication_score=scores["communication_score"],
        covered_concepts=scores["covered_concepts"],
        missing_concepts=scores["missing_concepts"],
    ))
    db.flush()


def _join(items: List[str]) -> str:
    return " and ".join(items)
