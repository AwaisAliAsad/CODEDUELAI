"""Nova should sound like a person: varied lines, no repeats, time to think."""

from app.services import phrases
from app.services.interviewer import _intent


def test_pick_never_repeats_until_pool_is_used_up():
    used = []
    pool = phrases.POOLS["praise"]
    seen = []
    for _ in range(len(pool)):
        text, tag = phrases.pick("praise", used, name="Sara")
        used.append(tag)
        seen.append(tag)
    assert len(set(seen)) == len(pool)
    # Next pick reuses the one used longest ago
    _, tag = phrases.pick("praise", used, name="Sara")
    assert tag == seen[0]


def test_every_template_formats():
    fmt = dict(name="Sara", nova="Nova", role="engineer", count=3, qword="questions", topic="DBMS", level="easy", number=2,
               ordinal="second", concepts="indexes", concept="indexes", note="An index speeds up reads.")
    for key, pool in phrases.POOLS.items():
        for i in range(len(pool)):
            text, _ = phrases.pick(key, [f"{key}:{j}" for j in range(len(pool)) if j != i], **fmt)
            assert "{" not in text, (key, text)


def test_thinking_out_loud_is_not_an_answer():
    assert _intent("let me think") == "wait"
    assert _intent("um, one second") == "wait"
    assert _intent("hold on") == "wait"
    assert _intent("wait, a deadlock is when two transactions each hold a lock the other needs") == "answer"


def test_full_interview_has_no_repeated_lines(client, candidate):
    sid = client.post("/api/interview/setup", headers=candidate, json={"topic": "OOP", "difficulty": "Easy", "question_count": 3}).json()["session_id"]
    client.post(f"/api/interview/session/{sid}/consent", headers=candidate,
                json={"mode": "full", "camera": True, "microphone": True, "browser_monitoring": True})
    turn = client.post(f"/api/interview/session/{sid}/start", headers=candidate).json()
    assert len(turn["messages"]) == 2  # greeting, then the first question
    ai = [m["text"] for m in turn["messages"]]
    answers = ["let me think", "I am not sure, can you repeat the question", "give me a hint",
               "it is about classes and objects", "skip", "objects bundle data and behaviour", "i don't know", "pass", "skip"]
    for a in answers:
        turn = client.post(f"/api/interview/session/{sid}/chat", headers=candidate, json={"message": a}).json()
        new = [m for m in turn["messages"] if m["speaker"] == "AI"]
        assert 1 <= len(new) <= 2, [m["text"] for m in new]  # never a burst of short messages
        ai += [m["text"] for m in new]
        if turn["state"]["mode"] == "done":
            break
    assert turn["state"]["mode"] == "done"
    # Glue lines never repeat (question text itself may be repeated on request)
    glue = [t for t in ai if "?" not in t]
    assert len(glue) == len(set(glue)), glue


def test_saying_the_question_was_repeated_is_not_an_answer():
    assert _intent("you just ask the same question again") == "complaint"
    assert _intent("you already asked that") == "complaint"
    assert _intent("can you repeat the question") == "repeat"


def test_weak_answers_never_get_the_same_follow_up_twice(client, candidate):
    sid = client.post("/api/interview/setup", headers=candidate,
                      json={"topic": "System Design", "difficulty": "Easy", "question_count": 1}).json()["session_id"]
    client.post(f"/api/interview/session/{sid}/consent", headers=candidate,
                json={"mode": "full", "camera": True, "microphone": True, "browser_monitoring": True})
    turn = client.post(f"/api/interview/session/{sid}/start", headers=candidate).json()
    assert "1 System Design questions" not in turn["messages"][0]["text"]
    asked, weak_lines = [], []
    for _ in range(4):
        turn = client.post(f"/api/interview/session/{sid}/chat", headers=candidate,
                           json={"message": "it is something to do with computers and the internet in general"}).json()
        ai = [m for m in turn["messages"] if m["speaker"] == "AI"]
        asked += [m["text"] for m in ai if m["kind"] == "followup"]
        if turn["state"]["mode"] == "done":
            closing = ai[-1]["text"]
            break
    assert turn["state"]["mode"] == "done"
    assert len(asked) == len(set(asked)), asked
    # Moving on after a weak answer must not promise to "push on" it
    assert not any(line.split(".")[0] + "." in closing for line in phrases.POOLS["weak"]), closing


def test_complaint_gets_an_apology_and_moves_on(client, candidate):
    sid = client.post("/api/interview/setup", headers=candidate,
                      json={"topic": "OOP", "difficulty": "Easy", "question_count": 2}).json()["session_id"]
    client.post(f"/api/interview/session/{sid}/consent", headers=candidate,
                json={"mode": "full", "camera": True, "microphone": True, "browser_monitoring": True})
    client.post(f"/api/interview/session/{sid}/start", headers=candidate)
    turn = client.post(f"/api/interview/session/{sid}/chat", headers=candidate,
                       json={"message": "you just ask the same question again"}).json()
    ai = [m["text"] for m in turn["messages"] if m["speaker"] == "AI"]
    assert ai[0] in [t for t in phrases.POOLS["apology"]]
    assert turn["state"]["question_index"] == 1


def test_new_interviews_avoid_questions_already_asked(client, candidate):
    seen = []
    for _ in range(3):  # the bank has 3 Easy questions per topic
        s = client.post("/api/interview/setup", headers=candidate,
                        json={"topic": "System Design", "difficulty": "Easy", "question_count": 1}).json()
        start = client.post(f"/api/interview/session/{s['session_id']}/consent", headers=candidate,
                            json={"mode": "full", "camera": True, "microphone": True, "browser_monitoring": True})
        turn = client.post(f"/api/interview/session/{s['session_id']}/start", headers=candidate).json()
        seen.append(turn["state"]["question_id"])
    assert len(set(seen)) == 3, seen


def test_one_question_interview_reads_naturally(client, candidate):
    sid = client.post("/api/interview/setup", headers=candidate,
                      json={"topic": "OS", "difficulty": "Easy", "question_count": 1}).json()["session_id"]
    client.post(f"/api/interview/session/{sid}/consent", headers=candidate,
                json={"mode": "full", "camera": True, "microphone": True, "browser_monitoring": True})
    hello = client.post(f"/api/interview/session/{sid}/start", headers=candidate).json()["messages"][0]["text"]
    assert "one OS question" in hello and "each one" not in hello
