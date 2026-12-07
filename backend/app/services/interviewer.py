"""
Nova, the AI interviewer.

Nova runs the conversation like a real interviewer:
  greets the candidate, asks each question, listens, reacts to the answer,
  asks up to two follow ups on missed concepts, gives hints, repeats a
  question on request, and closes the interview.

Every follow up, hint and short explanation is RETRIEVED from the RAG
knowledge base (services/rag.py). Nova does not call any LLM API.
Small talk (greeting, reactions, transitions) is rephrased by a small local
model (services/llm.py) so Nova does not repeat the same fixed lines.
Questions and follow ups are always spoken word for word from the knowledge base.
"""

import random
import re
from typing import Dict, List

from sqlalchemy.orm import Session

from app.models.evaluation import AnswerEvaluation
from app.models.interview import InterviewSession
from app.models.question import Question
from app.models.user import User
from app.services import evaluator, llm, rag
from app.services.integrity import answer_check, service as integrity

INTERVIEWER = {"name": "Nova", "role": "Senior Software Engineer"}
MAX_FOLLOWUPS = 2

INTENTS = {
    "repeat": r"\b(repeat|say (that|it) again|again please|pardon|didn'?t (get|hear)|come again)\b",
    "hint": r"\b(hint|clue|help me|give me a tip)\b",
    "skip": r"\b(skip|pass|next question|no idea|i don'?t know|not sure|dont know|i have no clue)\b",
}

PRAISE = ["That's a solid answer.", "Nice, that's what I was looking for.", "Good explanation.", "Great, that covers it well."]
PARTIAL = ["Okay, you're on the right track.", "Good start.", "Alright, that's partly there.", "Okay, I see where you're going."]
WEAK = ["Hmm, I think a few key ideas are missing.", "Okay, let's dig a little deeper.", "I see. Let me push on that a bit."]
GREETINGS = [
    "Hi {name}, I'm {nova}, a {role} here at CodeDuel. Nice to meet you.",
    "Hello {name}, good to see you. I'm {nova}, a {role} at CodeDuel.",
    "Hey {name}, thanks for joining. I'm {nova}, and I'm a {role} here at CodeDuel.",
]
CLOSINGS = [
    "That was the last question. Thanks {name}, you did well to get through all of it.",
    "And that's the end of the interview. Thank you {name}, I enjoyed talking with you.",
    "That wraps it up, {name}. Thanks for walking me through your thinking today.",
]
TRANSITIONS = ["Let's move on.", "Alright, next one.", "Okay, moving to the next question.", "Let's keep going."]


# ---------------------------------------------------------------- helpers

def _questions(db: Session, session: InterviewSession) -> List[Question]:
    rows = db.query(Question).filter(Question.id.in_(session.question_ids)).all()
    by_id = {q.id: q for q in rows}
    return [by_id[i] for i in session.question_ids if i in by_id]


def _say(session: InterviewSession, out: List[Dict], speaker: str, text: str, kind: str, concept: str = None) -> None:
    msg = {"speaker": speaker, "text": text, "kind": kind}
    if concept:
        msg["concept"] = concept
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
    lead = "Here's the first one." if first else f"Question {number} of {len(questions)}."
    _say(session, out, "AI", f"{lead} {q.prompt}", "question")
    return _state(session, questions, "answering", q.prompt)


def _next_or_finish(session: InterviewSession, questions: List[Question], out: List[Dict], user: User) -> Dict:
    session.current_index += 1
    session.followup_count = 0
    if session.current_index >= len(questions):
        session.current_index = len(questions)
        first = user.full_name.split()[0]
        closing = random.choice(CLOSINGS).format(name=first)
        _say(session, out, "AI", f"{closing} Click End interview whenever you're ready and I'll prepare your report.", "closing")
        return _state(session, questions, "done")
    _say(session, out, "AI", llm.phrase(random.choice(TRANSITIONS), context="Moving to the next interview question."), "transition")
    return _ask_question(session, questions, out)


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
        _say(session, out, "AI", f"Welcome back {first_name}. We were on question {session.current_index + 1}. {q.prompt}", "question")
        db.commit()
        return {"messages": session.transcript, "state": _state(session, questions, "answering", q.prompt)}

    session.status = "in_progress"
    session.current_index = 0
    session.followup_count = 0
    session.transcript = []
    # Greeting and closing carry names and roles, so they use varied templates (the small model can drift on those)
    hello = random.choice(GREETINGS).format(name=first_name, nova=INTERVIEWER["name"], role=INTERVIEWER["role"].lower())
    _say(
        session, out, "AI",
        f"{hello} Today we'll go through {len(questions)} {session.topic} questions at {session.difficulty.lower()} level. "
        "Think out loud, take your time, and if you get stuck just ask me for a hint or to repeat the question.",
        "greeting",
    )
    state = _ask_question(session, questions, out, first=True)
    db.commit()
    return {"messages": out, "state": state}


def reply(db: Session, session: InterviewSession, user: User, message: str) -> Dict:
    """React to one candidate message and decide what Nova says next."""
    questions = _questions(db, session)
    out: List[Dict] = []

    if session.current_index >= len(questions):
        _say(session, out, "AI", "We're all done. Click End interview to see your report.", "closing")
        db.commit()
        return {"messages": out, "state": _state(session, questions, "done"), "evaluation": None}

    q = questions[session.current_index]
    in_followup = session.followup_count > 0
    mode = "followup" if in_followup else "answering"
    _say(session, out, "You", message, "answer")
    intent = _intent(message)

    # --- Repeat the current question
    if intent == "repeat":
        last_prompt = _current_prompt(session, q)
        _say(session, out, "AI", f"Sure, here it is again. {last_prompt}", "repeat")
        db.commit()
        return {"messages": out, "state": _state(session, questions, mode, last_prompt), "evaluation": None}

    missing = [c for c in q.concept_names if c not in _covered_so_far(db, session, q)]

    # --- Hint: retrieve the knowledge note closest to the question for a missing concept
    if intent == "hint":
        hits = rag.retrieve(q.prompt, q.topic, "followup", concepts=missing, k=1)
        concept = hits[0]["concept"] if hits else q.concept_names[0]
        _say(session, out, "AI", f"Here's a hint: think about {concept}. How does it connect to the question?", "hint")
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
        teach = f" Quick pointer for later: {notes[0]['text']}" if notes else ""
        comfort = llm.phrase("No problem, that one is tricky.", context="The candidate skipped a question.")
        _say(session, out, "AI", f"{comfort}{teach}", "ack")
        state = _next_or_finish(session, questions, out, user)
        db.commit()
        return {"messages": out, "state": state, "evaluation": None}

    # --- A real answer: evaluate it with the RAG evaluator
    verify = _pending_verification(session)
    scores = evaluator.evaluate(q, message)
    _save(db, session, q, message, is_followup=in_followup, scores=scores)

    if verify:
        # Answer to the verification question: check it, react neutrally, move on
        _verify_result(db, session, q, verify, message, skipped=False)
        _say(session, out, "AI", llm.phrase("Thanks, that helps me understand your reasoning.", context="After a verification question."), "ack")
        state = _next_or_finish(session, questions, out, user)
        db.commit()
        return {"messages": out, "state": state, "evaluation": scores}
    covered_now = _covered_so_far(db, session, q)
    still_missing = [c for c in q.concept_names if c not in covered_now]
    quality = 0.6 * scores["concept_score"] + 0.4 * scores["similarity_score"]

    if quality >= 70:
        ack = random.choice(PRAISE)
        if scores["covered_concepts"]:
            ack += f" I liked how you brought in {_join(scores['covered_concepts'][:2])}."
    elif quality >= 40:
        ack = random.choice(PARTIAL)
    else:
        ack = random.choice(WEAK)
    ack = llm.phrase(ack, context=f"Reacting to the candidate's answer. Answer quality: {round(quality)} out of 100.")

    # Ask a follow up on a missed concept (retrieved from the knowledge base)
    if still_missing and session.followup_count < MAX_FOLLOWUPS:
        query = f"{q.prompt} {message}"
        hits = rag.retrieve(query, q.topic, "followup", concepts=still_missing, k=1)
        hit = next((h for h in hits if h["question_id"] == q.id), hits[0] if hits else None)
        if hit:
            session.followup_count += 1
            weak = hit["concept"]
            _say(session, out, "AI", ack, "ack")
            # Tell the candidate exactly which concept was weak and why the follow up is coming
            _say(
                session, out, "AI",
                f"One thing I noticed: your answer didn't really cover {weak}, and that's a key part of this question. "
                f"So my follow up is about {weak}.",
                "weak_concept", concept=weak,
            )
            _say(session, out, "AI", hit["text"], "followup", concept=weak)
            db.commit()
            return {"messages": out, "state": _state(session, questions, "followup", hit["text"]), "evaluation": scores}

    # Very strong first answer: one verification question about a concept they covered
    if not in_followup and not still_missing and quality >= answer_check.VERIFY_MIN_QUALITY:
        hit = answer_check.verification_question(q, scores["covered_concepts"])
        if hit:
            session.followup_count = MAX_FOLLOWUPS  # no further follow ups on this question
            _say(session, out, "AI", ack, "ack")
            _say(
                session, out, "AI",
                f"You covered {hit['concept']} well. So I can understand your reasoning, one quick question on it. {hit['text']}",
                "verify", concept=hit["concept"],
            )
            db.commit()
            return {"messages": out, "state": _state(session, questions, "followup", hit["text"]), "evaluation": scores}

    _say(session, out, "AI", ack, "ack")
    state = _next_or_finish(session, questions, out, user)
    db.commit()
    return {"messages": out, "state": state, "evaluation": scores}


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
