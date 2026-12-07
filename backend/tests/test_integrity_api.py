"""Integration tests for consent, event intake, recruiter review, export and retention."""

from datetime import datetime, timedelta, timezone

from app.models.evaluation import IntegrityEvent
from app.models.interview import InterviewSession
from app.services.integrity import service as integrity

FULL = {"mode": "full", "camera": True, "microphone": True, "browser_monitoring": True}


def _setup(client, headers):
    return client.post("/api/interview/setup", headers=headers, json={"topic": "DBMS", "difficulty": "Medium", "question_count": 1}).json()["session_id"]


def _event(client, headers, sid, **body):
    return client.post(f"/api/interview/session/{sid}/events", headers=headers, json=body)


# ---------------------------------------------------------------- consent

def test_interview_cannot_start_without_consent(client, candidate):
    sid = _setup(client, candidate)
    assert client.post(f"/api/interview/session/{sid}/start", headers=candidate).status_code == 400
    assert _event(client, candidate, sid, event_type="TAB_SWITCH").status_code == 403


def test_consent_rules(client, candidate):
    sid = _setup(client, candidate)
    url = f"/api/interview/session/{sid}/consent"
    assert client.post(url, headers=candidate, json={**FULL, "browser_monitoring": False}).status_code == 400
    assert client.post(url, headers=candidate, json={**FULL, "camera": False}).status_code == 400
    assert client.post(url, headers=candidate, json={"mode": "accommodated", "browser_monitoring": True}).status_code == 400
    r = client.post(url, headers=candidate, json={"mode": "accommodated", "browser_monitoring": True, "accommodation_reason": "I use a screen reader"})
    assert r.status_code == 200
    assert r.json()["consent_given"] and r.json()["monitoring_mode"] == "accommodated"


def test_accommodation_reason_is_encrypted_at_rest(client, candidate, db_session):
    sid = _setup(client, candidate)
    client.post(f"/api/interview/session/{sid}/consent", headers=candidate, json={"mode": "accommodated", "browser_monitoring": True, "accommodation_reason": "No webcam on this laptop"})
    db_session.expire_all()
    stored = db_session.get(InterviewSession, sid).accommodation_reason
    assert stored and "webcam" not in stored


# ---------------------------------------------------------------- events

def test_server_caps_confidence_and_decides_deduction(client, candidate, started):
    r = _event(client, candidate, started, event_type="MULTIPLE_FACES", confidence=0.99).json()
    assert r["logged"] and r["confidence"] <= 0.85 and r["penalty"] == 5
    r = _event(client, candidate, started, event_type="SECOND_VOICE", confidence=1.0).json()
    assert r["confidence"] <= 0.75 and r["penalty"] == 0  # audio alone never costs marks
    r = _event(client, candidate, started, event_type="TAB_SWITCH", duration_ms=1500).json()
    assert r["penalty"] == 0 and r["severity"] == "LOW"  # back inside the grace period


def test_repeats_inside_window_are_merged(client, candidate, started):
    first = _event(client, candidate, started, event_type="MULTIPLE_FACES").json()
    second = _event(client, candidate, started, event_type="MULTIPLE_FACES").json()
    assert second["merged"] and second["event_id"] == first["event_id"] and second["occurrences"] == 2
    assert second["penalty"] == first["penalty"]  # merged repeats are not deducted again


def test_hardware_failure_is_technical_not_cheating(client, candidate, started, db_session):
    r = _event(client, candidate, started, event_type="CAMERA_UNAVAILABLE", evidence={"reason": "permission blocked"}).json()
    assert r["category"] == "technical" and r["severity"] == "INFO" and r["penalty"] == 0
    db_session.expire_all()
    assert integrity.risk_for(db_session, started)["score"] == 0


def test_unknown_event_type_is_rejected(client, candidate, started):
    assert _event(client, candidate, started, event_type="KEYLOGGER").status_code == 422


def test_evidence_is_filtered_and_encrypted(client, candidate, started, db_session):
    r = _event(client, candidate, started, event_type="PASTE_ATTEMPT", evidence={"chars": 512, "blob": "x" * 500, "nested": {"a": 1}}).json()
    db_session.expire_all()
    row = db_session.query(IntegrityEvent).filter_by(event_uid=r["event_id"]).first()
    assert row.evidence and "512" not in row.evidence  # ciphertext, not JSON
    stored = integrity.events_for(db_session, started, with_evidence=True)
    evidence = next(e["evidence"] for e in stored if e["event_id"] == r["event_id"])
    assert evidence == {"chars": 512}  # long and nested values dropped
    assert "evidence" not in r  # the candidate's response carries no evidence


def test_events_only_from_the_session_owner(client, other_candidate, started):
    assert _event(client, other_candidate, started, event_type="TAB_SWITCH").status_code == 404
    assert client.post(f"/api/interview/session/{started}/heartbeat", headers=other_candidate, json={}).status_code == 404


def test_heartbeat_feeds_live_status(client, candidate, recruiter, started):
    hb = {"camera": "on", "face_present": True, "face_count": 1, "microphone": "on", "speech": "candidate", "fullscreen": True, "identity": "verified", "behaviour_score": 81}
    assert client.post(f"/api/interview/session/{started}/heartbeat", headers=candidate, json=hb).json() == {"ok": True}
    live = client.get(f"/api/recruiter/sessions/{started}", headers=recruiter).json()["live"]
    assert live["online"] and live["face_count"] == 1 and live["identity"] == "verified"


def test_liveness_failure_is_recorded(client, candidate, recruiter, started):
    r = client.post(f"/api/interview/session/{started}/liveness", headers=candidate, json={"status": "failed", "details": {"blinked": False}})
    assert r.json()["liveness_status"] == "failed"
    events = client.get(f"/api/recruiter/sessions/{started}", headers=recruiter).json()["events"]
    assert any(e["event_type"] == "LIVENESS_FAILED" for e in events)


# ---------------------------------------------------------------- recruiter

def test_recruiter_endpoints_need_the_recruiter_role(client, candidate, started):
    assert client.get("/api/recruiter/sessions", headers=candidate).status_code == 403
    assert client.get(f"/api/recruiter/sessions/{started}", headers=candidate).status_code == 403
    assert client.get("/api/recruiter/sessions").status_code in (401, 403)


def test_recruiter_sees_risk_and_evidence(client, candidate, recruiter, started):
    _event(client, candidate, started, event_type="MULTIPLE_FACES")
    _event(client, candidate, started, event_type="SECOND_VOICE")
    _event(client, candidate, started, event_type="TAB_SWITCH", duration_ms=9000)
    listed = {i["interview_id"]: i for i in client.get("/api/recruiter/sessions", headers=recruiter).json()}
    assert started in listed and listed[started]["risk"]["score"] > 0
    detail = client.get(f"/api/recruiter/sessions/{started}", headers=recruiter).json()
    assert detail["risk_detail"]["correlation_multiplier"] > 1
    assert all("evidence" in e and "evidence_ref" in e for e in detail["events"])


def test_dismiss_needs_a_reason_and_returns_the_marks(client, candidate, recruiter, started):
    ev = _event(client, candidate, started, event_type="MULTIPLE_FACES").json()
    before = client.get(f"/api/recruiter/sessions/{started}", headers=recruiter).json()
    assert before["scores"]["deduction"] == 5
    url = f"/api/recruiter/events/{ev['event_id']}"
    assert client.patch(url, headers=recruiter, json={"status": "dismissed"}).status_code == 400
    r = client.patch(url, headers=recruiter, json={"status": "dismissed", "note": "Sibling walked past; candidate did not interact"})
    assert r.status_code == 200 and r.json()["review_status"] == "dismissed"
    after = client.get(f"/api/recruiter/sessions/{started}", headers=recruiter).json()
    assert after["scores"]["deduction"] == 0 and after["risk"]["score"] < before["risk"]["score"]
    # Reopen brings it back
    client.patch(url, headers=recruiter, json={"status": "open"})
    assert client.get(f"/api/recruiter/sessions/{started}", headers=recruiter).json()["scores"]["deduction"] == 5
    assert client.patch("/api/recruiter/events/not-a-real-id", headers=recruiter, json={"status": "investigate"}).status_code == 404


def test_final_review_and_notes(client, recruiter, started):
    r = client.patch(f"/api/recruiter/sessions/{started}/review", headers=recruiter, json={"status": "cleared", "notes": "Reviewed timeline, no concerns"})
    assert r.json() == {"review_status": "cleared", "review_notes": "Reviewed timeline, no concerns"}
    assert client.patch(f"/api/recruiter/sessions/{started}/review", headers=recruiter, json={"status": "disqualified"}).status_code == 422


def test_export_json_and_csv(client, candidate, recruiter, started):
    _event(client, candidate, started, event_type="TAB_SWITCH", duration_ms=6000)
    j = client.get(f"/api/recruiter/sessions/{started}/export?format=json", headers=recruiter)
    assert j.status_code == 200 and "attachment" in j.headers["content-disposition"] and '"risk_detail"' in j.text
    c = client.get(f"/api/recruiter/sessions/{started}/export?format=csv", headers=recruiter)
    assert c.status_code == 200 and c.text.splitlines()[0].startswith("event_id") and "TAB_SWITCH" in c.text


# ---------------------------------------------------------------- retention

def test_retention_purges_old_monitoring_data(client, candidate, started, db_session):
    _event(client, candidate, started, event_type="TAB_SWITCH", duration_ms=6000)
    s = db_session.get(InterviewSession, started)
    s.ended_at = datetime.now(timezone.utc) - timedelta(days=400)
    db_session.commit()
    removed = integrity.purge_expired(db_session)
    assert removed >= 1
    db_session.expire_all()
    assert db_session.query(IntegrityEvent).filter_by(session_id=started).count() == 0
    assert db_session.get(InterviewSession, started).live_status is None
