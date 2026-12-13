"""GPT-4o interviewer: fresh questions, understanding meta requests, half answers, fallback. GPT is mocked."""

import pytest

from app.core.config import settings
from app.services import gpt

CONSENT = {"mode": "full", "camera": True, "microphone": True, "browser_monitoring": True}


def _concepts(tag):
    return [{"name": f"{tag} idea {i}", "aliases": [f"{tag} word {i}"], "followup": f"What about {tag} idea {i}?",
             "note": f"{tag} idea {i} explained."} for i in range(4)]


@pytest.fixture
def gpt_on(monkeypatch):
    monkeypatch.setattr(settings, "AI_PROVIDER", "groq")
    monkeypatch.setattr(settings, "AI_API_KEY", "test-key")
    # Never call Groq from tests: its voice counts as "not available"
    monkeypatch.setattr(gpt, "_voice_probe", {"ok": False, "at": float("inf")})
    monkeypatch.setattr(gpt, "intro_turn", lambda state: {"intent": "intro", "say": "Nice to meet you, Awais."})
    made = {"n": 0}

    def fake_questions(topic, difficulty, count, avoid):
        out = []
        for _ in range(count):
            made["n"] += 1
            tag = f"fresh{made['n']}"
            out.append({"difficulty": difficulty, "prompt": f"Tell me about {tag} in {topic}?",
                        "reference_answer": f"A {tag} answer about {topic} with enough words to embed.", "concepts": _concepts(tag)})
        return out

    monkeypatch.setattr(gpt, "generate_questions", fake_questions)
    monkeypatch.setattr(gpt, "judge_concepts", lambda question, concepts, answer: [])
    return monkeypatch


def _start(client, headers, count=2):
    sid = client.post("/api/interview/setup", headers=headers, json={"topic": "OOP", "difficulty": "Easy", "question_count": count}).json()["session_id"]
    client.post(f"/api/interview/session/{sid}/consent", headers=headers, json=CONSENT)
    client.post(f"/api/interview/session/{sid}/start", headers=headers)
    # Introductions first, like a real interview; the reply ends with the first question
    first = client.post(f"/api/interview/session/{sid}/chat", headers=headers, json={"message": "Hi, I'm Awais, a CS student at COMSATS"}).json()
    return sid, first


def _turn(monkeypatch, **reply):
    base = {"intent": "answer", "action": "next_question", "probe_concept": "", "say": "Nice.", "transition": "Next one.", "clean_answer": ""}
    monkeypatch.setattr(gpt, "interviewer_turn", lambda state: {**base, **reply})


def test_every_interview_gets_fresh_questions(client, candidate, gpt_on):
    _, a = _start(client, candidate)
    _, b = _start(client, candidate)
    assert "fresh" in a["messages"][-1]["text"]
    assert a["messages"][-1]["text"] != b["messages"][-1]["text"]


def test_cant_hear_restates_and_stays_on_the_question(client, candidate, gpt_on):
    sid, first = _start(client, candidate)
    _turn(gpt_on, intent="cant_hear", action="next_question", say="Sorry about that! I asked: tell me about it?")
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "I can't hear you"}).json()
    assert r["state"]["question_index"] == 0  # GPT cannot skip a question on a meta request
    assert r["messages"][-1]["kind"] == "repeat"
    assert "Sorry" in r["messages"][-1]["text"]
    assert r["evaluation"] is None


def test_half_answer_waits_and_is_joined_with_the_rest(client, candidate, gpt_on):
    sid, _ = _start(client, candidate)
    _turn(gpt_on, intent="incomplete", action="stay", say="Mm-hmm, go on.")
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "it is a method to"}).json()
    assert r["messages"][-1]["text"] == "Mm-hmm, go on."
    seen = {}
    _turn(gpt_on)
    gpt_on.setattr(gpt, "interviewer_turn", lambda state: seen.update(state) or {
        "intent": "answer", "action": "next_question", "probe_concept": "", "say": "Got it.", "transition": "", "clean_answer": ""})
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "overload with different parameters"}).json()
    assert seen["candidate_says"] == "it is a method to overload with different parameters"
    assert r["state"]["question_index"] == 1
    assert r["messages"][-1]["kind"] == "question"


def test_follow_up_limit_is_enforced_by_the_server(client, candidate, gpt_on):
    sid, _ = _start(client, candidate)
    _turn(gpt_on, action="follow_up", say="Can you say more about that?")
    for _ in range(2):
        r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "something vague"}).json()
        assert r["state"]["mode"] == "followup"
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "still vague"}).json()
    assert r["state"]["question_index"] == 1  # third follow up refused: moved on


def test_gpt_failure_falls_back_to_rag_interviewer(client, candidate, gpt_on):
    sid, _ = _start(client, candidate)

    def broken(state):
        raise gpt.GPTError("timeout")

    gpt_on.setattr(gpt, "interviewer_turn", broken)
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "can you repeat the question"})
    assert r.status_code == 200
    assert r.json()["messages"][-1]["kind"] == "repeat"


def test_rag_fallback_understands_cant_hear():
    from app.services.interviewer import _intent

    assert _intent("I can't hear you") == "repeat"
    assert _intent("sorry I didn't catch that") == "repeat"
    assert _intent("what was the question") == "repeat"


def test_free_provider_has_no_paid_voice(client, candidate, gpt_on):
    status = client.get("/api/interview/ai-status").json()
    assert status["provider"] == "groq" and status["voice"] == "browser"
    r = client.post("/api/interview/voice", headers=candidate, json={"text": "hello"})
    assert r.status_code == 503  # the browser uses the free Kokoro voice instead


def test_transcribe_passes_audio_to_whisper(client, candidate, gpt_on):
    seen = {}

    def fake(audio, filename, content_type, hint=""):
        seen.update(size=len(audio), hint=hint)
        return "runtime polymorphism is method overriding"

    gpt_on.setattr(gpt, "transcribe", fake)
    assert client.get("/api/interview/ai-status").json()["stt"] == "whisper"
    r = client.post("/api/interview/transcribe", headers=candidate,
                    files={"file": ("a.webm", b"\x1a\x45\xdf\xa3" * 100, "audio/webm")}, data={"hint": "What is polymorphism?"})
    assert r.status_code == 200 and r.json()["text"].startswith("runtime polymorphism")
    assert seen == {"size": 400, "hint": "What is polymorphism?"}


def test_transcribe_without_key_tells_the_browser_to_keep_its_text(client, candidate):
    r = client.post("/api/interview/transcribe", headers=candidate, files={"file": ("a.webm", b"abc", "audio/webm")})
    assert r.status_code == 503


def test_prepared_flow_answers_the_candidates_own_question(client, candidate):
    """With no AI (or all models busy), a question for Nova is still not taken as an answer."""
    sid, _ = _start(client, candidate)
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "how many questions are left?"}).json()
    nova = [m for m in r["messages"] if m["speaker"] == "AI"]
    assert nova[-1]["kind"] == "reply" and "question 1 of" in nova[-1]["text"]
    assert r["state"]["mode"] == "answering"  # still on the same question


def test_rate_limited_model_hands_over_to_the_backup(gpt_on, monkeypatch):
    class R:
        def __init__(self, code, content=None):
            self.status_code, self.text = code, "rate limit"
            self._c = content

        def json(self):
            return {"choices": [{"message": {"content": self._c}}]}

    calls = []

    class C:
        def post(self, url, json, timeout):
            calls.append(json["model"])
            return R(429) if len(calls) == 1 else R(200, '{"intent": "question", "action": "stay", "say": "Two more."}')

    monkeypatch.setattr(gpt, "_http", lambda: C())
    assert gpt._chat_json("s", "u", 100, 5)["say"] == "Two more."
    monkeypatch.setattr(settings, "AI_MODEL", "")
    assert calls == ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]


def test_nova_replies_use_the_fastest_model_first(gpt_on):
    assert gpt._models(fast=True)[0] == "qwen/qwen3.8-27b"
    assert gpt._models()[0] == "openai/gpt-oss-120b"  # fresh questions: strongest model


def test_candidate_picks_novas_voice(client, candidate, gpt_on):
    gpt_on.setattr(gpt, "_voice_probe", {"ok": True, "at": float("inf")})
    said = []
    gpt_on.setattr(gpt, "_groq_speech", lambda text, timeout=15.0, voice=None: said.append(voice) or b"RIFF....")
    listing = client.get("/api/interview/voices").json()
    assert listing["default"] == "hannah" and {"troy", "diana"} <= {v["id"] for v in listing["voices"]}
    r = client.post("/api/interview/voice", headers=candidate, json={"text": "Hi there", "voice": "troy"})
    assert r.status_code == 200 and r.headers["content-type"] == "audio/wav"
    client.post("/api/interview/voice", headers=candidate, json={"text": "Hi there", "voice": "not-a-voice"})
    assert said == ["troy", "hannah"]  # an unknown voice falls back to the default


def test_continue_please_gets_the_question_not_go_ahead(client, candidate, gpt_on):
    turns = iter([
        {"intent": "incomplete", "action": "stay", "say": "Mm-hmm, go ahead.", "transition": "", "clean_answer": "tcp is"},
        {"intent": "incomplete", "action": "stay", "say": "Mm-hmm, go ahead.", "transition": "", "clean_answer": "the"},
        {"intent": "ready", "action": "stay", "say": "Sure. So, what does TCP stand for?", "transition": "", "clean_answer": ""},
    ])
    gpt_on.setattr(gpt, "interviewer_turn", lambda state: next(turns))
    sid, _ = _start(client, candidate)
    say = lambda m: [x for x in client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": m}).json()["messages"] if x["speaker"] == "AI"][-1]
    assert say("tcp is")["text"] == "Mm-hmm, go ahead."
    second = say("the")
    assert second["kind"] == "repeat" and second["text"].startswith("Sure, here it is again.")  # never "go ahead" twice
    assert say("yes please continue")["text"] == "Sure. So, what does TCP stand for?"


def test_prepared_flow_continue_restates_the_question(client, candidate):
    sid, first = _start(client, candidate)
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "yes please continue"}).json()
    nova = [m for m in r["messages"] if m["speaker"] == "AI"][-1]
    assert nova["kind"] == "repeat"


def test_voice_daily_limit_keeps_one_voice_per_interview(monkeypatch, tmp_path):
    """Groq allows Orpheus a few thousand characters a day: an interview only starts with it
    when enough is left for the whole interview, so Nova's voice never changes half way."""
    from app.services import gpt

    monkeypatch.setattr(gpt, "_QUOTA_FILE", tmp_path / "usage.json")
    monkeypatch.setattr(gpt, "_quota", {"events": [], "blocked_until": 0.0, "loaded": True})
    monkeypatch.setattr(gpt, "provider", lambda: "groq")
    monkeypatch.setattr(gpt, "voice_enabled", lambda: True)

    assert gpt.voice_left() == gpt.settings.GROQ_TTS_DAILY_CHARS
    assert gpt.voice_for_interview() is True

    gpt._quota_use(gpt.settings.GROQ_TTS_DAILY_CHARS - 1000)  # earlier interviews today
    assert gpt.voice_left() == 1000
    assert gpt.voice_for_interview() is False  # not enough for a whole interview: use one browser voice

    gpt._quota_hit(120, used=3596)  # Groq says the day's limit is reached, and how much it counted
    assert gpt.voice_left() == 4
    assert gpt._quota["blocked_until"] > 0


def _state_q(client, sid, headers):
    return client.get(f"/api/interview/session/{sid}", headers=headers).json()


def test_hint_then_move_on_really_moves_on(client, candidate, gpt_on):
    sid, first = _start(client, candidate, count=3)
    _turn(gpt_on, intent="hint", action="stay", say="The idea is a child class replaces the parent's method. Let's move on.")
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate,
                    json={"message": "I don't know, can you give me a hint or can we move on to the next question?"}).json()
    assert r["state"]["question_index"] == 1
    assert r["messages"][-1]["kind"] == "question"


def test_can_you_hear_me_repeats_the_real_question_only(client, candidate, gpt_on):
    sid, first = _start(client, candidate, count=3)
    question = first["messages"][-1]["text"]
    _turn(gpt_on, intent="cant_hear", action="stay", say="Yes! Let's move on. So, what is polymorphism?")
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "Hello, can you hear me?"}).json()
    line = r["messages"][-1]["text"]
    assert "polymorphism" not in line.lower()
    assert r["state"]["question_index"] == 0
    assert line.endswith(r["state"]["prompt"]) or r["state"]["prompt"] in line or question.split("?")[0][-20:] in line


def test_no_wrap_up_while_questions_are_left(client, candidate, gpt_on):
    sid, _ = _start(client, candidate, count=3)
    _turn(gpt_on, intent="answer", action="next_question", say="Exactly right. That's a wrap for the questions.")
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "fresh1 word 0 fresh1 word 1 fresh1 word 2"}).json()
    assert all("wrap" not in m["text"].lower() for m in r["messages"] if m["speaker"] == "AI")
    assert r["messages"][-1]["kind"] == "question"


def test_cant_hear_during_intro_asks_again_not_go_on(client, candidate, gpt_on):
    sid = client.post("/api/interview/setup", headers=candidate, json={"topic": "OOP", "difficulty": "Easy", "question_count": 1}).json()["session_id"]
    client.post(f"/api/interview/session/{sid}/consent", headers=candidate, json=CONSENT)
    client.post(f"/api/interview/session/{sid}/start", headers=candidate)
    gpt_on.setattr(gpt, "intro_turn", lambda state: {"intent": "incomplete", "say": "Mm-hmm, go on."})
    r = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": "No, I can't hear you. Why did you stop speaking?"}).json()
    line = r["messages"][-1]["text"]
    assert "go on" not in line.lower() and line.startswith("Sorry about that.")


def test_concept_judge_needs_a_real_quote(monkeypatch):
    concepts = [{"name": "ordering property", "note": "left smaller, right larger"}, {"name": "balanced tree", "note": "log height"}]
    answer = "So a BST keeps the smaller items on the left side and the larger items on the right side."
    monkeypatch.setattr(gpt, "_chat_json", lambda *a, **k: {"covered": [
        {"concept": "ordering property", "quote": "the smaller items on the left side and the larger items"},
        {"concept": "balanced tree", "quote": "the tree stays balanced"},  # never said: must not count
    ]})
    assert gpt.judge_concepts("What is a BST?", concepts, answer) == ["ordering property"]


def test_repeating_question_words_is_not_coverage():
    from types import SimpleNamespace
    from app.services import evaluator
    q = SimpleNamespace(prompt="What does O(1) access time mean?", concepts=[
        {"name": "constant time", "aliases": ["o(1)"], "note": "same steps no matter the size"}])
    assert evaluator.concept_coverage(q, "O 1 means it runs again and again", judged=[])["covered"] == []
    assert evaluator.concept_coverage(q, "anything", judged=["constant time"])["covered"] == ["constant time"]
